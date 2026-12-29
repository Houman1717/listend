import { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, Pressable, ActivityIndicator, useWindowDimensions, Alert, ScrollView, Platform, PixelRatio } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useAppColors } from '@/hooks/useAppColors';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { capture } from '@/lib/analytics';
import { preloadCoverColors } from '@/hooks/useCoverColors';
import { CARD_W, CARD_H } from '@/components/share/ShareCards';

// Full-screen preview of a share card with one Share button. The card renders
// at its real size (CARD_W x CARD_H) inside a scaled wrapper, so the capture
// is always the same 1080x1920 image whatever the phone. iOS's share sheet
// covers Instagram, Messages, WhatsApp and "Save Image".
//
// No router in here (Modal): actions that navigate are callbacks from the parent.

const GOLD = '#D4A017';

let cachedHandle: { userId: string; handle: string } | null = null;

function useOwnHandle(): string {
  const { user } = useAuth();
  const [handle, setHandle] = useState(cachedHandle && cachedHandle.userId === user?.id ? cachedHandle.handle : '');
  useEffect(() => {
    if (!user?.id || (cachedHandle?.userId === user.id && cachedHandle.handle)) return;
    let cancelled = false;
    supabase.from('profiles').select('username').eq('id', user.id).maybeSingle().then(({ data }) => {
      const h = (data as any)?.username ?? '';
      if (h) cachedHandle = { userId: user.id, handle: h };
      if (!cancelled) setHandle(h);
    });
    return () => { cancelled = true; };
  }, [user?.id]);
  return handle;
}

/** One page of a swipeable set (Year in Review's story slides). */
export type ShareSlide = {
  key: string; label: string; images: string[]; render: (handle: string) => React.ReactNode;
  /** A Pro slide seen by a free user: shown faded under a lock, and the button unlocks instead of sharing. */
  locked?: { title: string; onUnlock: () => void };
};

function ScaledCard({ scale, cardRef, children }: { scale: number; cardRef: (v: View | null) => void; children: React.ReactNode }) {
  return (
    <View style={{ width: CARD_W * scale, height: CARD_H * scale, borderRadius: 16, overflow: 'hidden' }}>
      <View style={{
        width: CARD_W, height: CARD_H,
        transform: [{ translateX: -(CARD_W * (1 - scale)) / 2 }, { translateY: -(CARD_H * (1 - scale)) / 2 }, { scale }],
      }}>
        <View ref={cardRef} collapsable={false} style={{ width: CARD_W, height: CARD_H }}>
          {children}
        </View>
      </View>
    </View>
  );
}

export function ShareCardSheet({ visible, onClose, kind, images, renderCard, slides, waiting = false, note, options, selected, onSelect, hint, toggle }: {
  visible: boolean;
  onClose: () => void;
  /** Analytics name: 'year' | 'month' | 'review' | 'top5' | 'streak'. */
  kind: string;
  /** Image URLs on the card; Share waits until they're loaded. */
  images?: string[];
  renderCard?: (handle: string) => React.ReactNode;
  /** Instead of one card: a set the user swipes through, sharing the one on screen. */
  slides?: ShareSlide[];
  /** The card still needs something besides its images; Share waits for it too. */
  waiting?: boolean;
  /** Optional line under the buttons, e.g. the Pro upsell on a free recap. */
  note?: { text: string; action: string; onPress: () => void };
  /** Optional picker above the card (Top 5: albums / artists / songs / all). */
  options?: { key: string; label: string }[];
  selected?: string;
  onSelect?: (key: string) => void;
  /** Small line above the card. Pass '' while it loads so its room is kept. */
  hint?: string;
  /** Optional tick-to-include button under the card. `hidden` keeps its room, for a card it doesn't apply to. */
  toggle?: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; value: boolean; onChange: (on: boolean) => void; hidden?: boolean };
}) {
  const app = useAppColors();
  const handle = useOwnHandle();
  const { width, height } = useWindowDimensions();
  const cardRefs = useRef<(View | null)[]>([]);
  const [page, setPage] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const ready = loaded && !waiting;
  const [busy, setBusy] = useState(false);

  // Load the covers before allowing a capture, or they come out blank.
  const allImages = slides ? slides.flatMap(sl => sl.images) : (images ?? []);
  const imagesKey = allImages.join('|');
  useEffect(() => {
    if (!visible) return;
    setPage(0);
    capture('share_card_opened', { kind });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    setLoaded(false);
    let done = false;
    const finish = () => { if (!done) { done = true; setLoaded(true); } };
    const giveUp = setTimeout(finish, 4000);
    // Each card's first image is the one it takes its colour from.
    const leads = slides ? slides.map(sl => sl.images[0]) : [images?.[0]];
    Promise.allSettled([
      allImages.length ? ExpoImage.prefetch(allImages, 'memory-disk') : true,
      preloadCoverColors(leads),
    ])
      .then(() => setTimeout(finish, 250));   // a beat for the views to paint
    return () => { done = true; clearTimeout(giveUp); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, imagesKey]);

  const hasPicker = !!options && options.length > 1;
  const multi = !!slides && slides.length > 1;
  const scale = Math.min((width - 48) / CARD_W, (height - (hasPicker ? 370 : multi ? 350 : 310) - (note ? 30 : 0) - (hint !== undefined ? 30 : 0) - (toggle ? 14 : 0)) / CARD_H, 1);
  const shownKind = slides ? `${kind}_${slides[page]?.key ?? ''}` : kind;
  const locked = slides?.[page]?.locked;

  async function share() {
    const target = cardRefs.current[slides ? page : 0];
    if (!target || busy) return;
    setBusy(true);
    try {
      // JPEG: a 1080x1920 PNG of album covers came out at 12 MB.
      const uri = await captureRef(target, {
        // iOS view-shot sizes in points and renders at screen scale, so 1080
        // there came out 3240x5760 on a 3x phone; Android sizes in pixels.
        format: 'jpg', quality: 0.92, result: 'tmpfile',
        width: Platform.OS === 'ios' ? 1080 / PixelRatio.get() : 1080,
        height: Platform.OS === 'ios' ? 1920 / PixelRatio.get() : 1920,
      });
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing isn’t available on this device');
        return;
      }
      await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Share' });
      capture('share_card_shared', { kind: shownKind });
    } catch (e: any) {
      console.warn('[share-card]', e?.message ?? e);
      Alert.alert('Couldn’t create the image', 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: app.placeholder, alignItems: 'center', justifyContent: 'center', paddingVertical: 50 }}>
        {hasPicker && (
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
            {options!.map(o => {
              const on = o.key === selected;
              return (
                <Pressable key={o.key} onPress={() => onSelect?.(o.key)} hitSlop={4}
                  style={({ pressed }) => ({
                    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18,
                    backgroundColor: on ? app.solid : app.surface, opacity: pressed ? 0.75 : 1,
                  })}>
                  <Text style={{ color: on ? app.onSolid : app.text, fontSize: 14, fontWeight: '700' }}>{o.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {hint !== undefined && (
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
            style={{ color: app.subtext, fontSize: 13.5, lineHeight: 18, fontWeight: '600', marginBottom: 12, paddingHorizontal: 24 }}>
            {hint || ' '}
          </Text>
        )}
        {slides ? (
          <>
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0, width }}
              onMomentumScrollEnd={e => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}>
              {slides.map((sl, i) => (
                <View key={sl.key} style={{ width, alignItems: 'center' }}>
                  <View>
                    <ScaledCard scale={scale} cardRef={v => { cardRefs.current[i] = v; }}>{sl.render(handle)}</ScaledCard>
                    {sl.locked && (
                      <Pressable onPress={sl.locked.onUnlock} style={{
                        position: 'absolute', left: 0, right: 0, bottom: 0, top: CARD_H * scale * 0.27,
                        borderBottomLeftRadius: 16, borderBottomRightRadius: 16,
                        backgroundColor: 'rgba(15,10,7,0.9)', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20,
                      }}>
                        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' }}>
                          <FontAwesome name="lock" size={22} color="#0F0A07" />
                        </View>
                        <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '800', textAlign: 'center' }}>{sl.locked.title}</Text>
                        <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13, textAlign: 'center', lineHeight: 18 }}>
                          A bonus slide for Pro members
                        </Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ))}
            </ScrollView>
            {multi && (
              <View style={{ alignItems: 'center', marginTop: 12, gap: 6 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {slides.map((sl, i) => (
                    <View key={sl.key} style={{
                      width: i === page ? 18 : 6, height: 6, borderRadius: 3,
                      backgroundColor: i === page ? app.tint : app.subtext, opacity: i === page ? 1 : 0.35,
                    }} />
                  ))}
                </View>
                <Text style={{ color: app.subtext, fontSize: 13.5, fontWeight: '600' }}>
                  {slides[page]?.label}, {page + 1} of {slides.length}{page === 0 ? '. Swipe for more' : ''}
                </Text>
              </View>
            )}
          </>
        ) : (
          <ScaledCard scale={scale} cardRef={v => { cardRefs.current[0] = v; }}>{renderCard?.(handle)}</ScaledCard>
        )}

        {toggle && (
          <Pressable onPress={() => toggle.onChange(!toggle.value)} disabled={toggle.hidden} hitSlop={6}
            accessibilityRole="checkbox" accessibilityState={{ checked: toggle.value }} accessibilityLabel={toggle.label}
            accessibilityElementsHidden={toggle.hidden} importantForAccessibility={toggle.hidden ? 'no-hide-descendants' : 'auto'}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, marginTop: 14, paddingLeft: 14, paddingRight: 8, borderRadius: 18,
              backgroundColor: app.surface, opacity: toggle.hidden ? 0 : pressed ? 0.75 : 1,
            })}>
            <Ionicons name={toggle.icon} size={14} color={toggle.value ? app.text : app.subtext} />
            <Text style={{ color: toggle.value ? app.text : app.subtext, fontSize: 14, fontWeight: '700' }}>{toggle.label}</Text>
            <View style={{
              width: 20, height: 20, borderRadius: 10, marginLeft: 2, alignItems: 'center', justifyContent: 'center',
              backgroundColor: toggle.value ? app.solid : 'transparent', borderWidth: toggle.value ? 0 : 1.5, borderColor: `${app.subtext}66`,
            }}>
              {toggle.value && <Ionicons name="checkmark-sharp" size={13} color={app.onSolid} />}
            </View>
          </Pressable>
        )}
        <View style={{ width: CARD_W * scale, marginTop: multi || toggle ? 14 : 20, gap: 10 }}>
          {locked ? (
            <Pressable
              onPress={locked.onUnlock}
              style={({ pressed }) => ({
                backgroundColor: app.solid, borderRadius: 26, height: 52, alignItems: 'center',
                flexDirection: 'row', justifyContent: 'center', gap: 8, opacity: pressed ? 0.85 : 1,
              })}>
              <FontAwesome name="lock" size={15} color={app.onSolid} />
              <Text style={{ color: app.onSolid, fontSize: 16, fontWeight: '800' }}>Unlock with Pro</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={share}
              disabled={!ready || busy}
              style={({ pressed }) => ({
                backgroundColor: app.solid, borderRadius: 26, height: 52, alignItems: 'center',
                flexDirection: 'row', justifyContent: 'center', gap: 8,
                opacity: pressed ? 0.85 : 1,
              })}>
              {(!ready || busy) && <ActivityIndicator size="small" color={app.onSolid} />}
              <Text style={{ color: app.onSolid, fontSize: 16, fontWeight: '800' }}>
                {!ready ? 'Getting it ready…' : 'Share'}
              </Text>
            </Pressable>
          )}
          {/* The whole line is one tap target, not just the gold words. */}
          {note && (
            <Pressable onPress={note.onPress}
              style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 20,
                paddingVertical: 13, paddingHorizontal: 16,
                backgroundColor: app.surface, opacity: pressed ? 0.8 : 1,
              })}>
              <Text style={{ flex: 1, color: app.subtext, fontSize: 13.5, lineHeight: 18, fontWeight: '500' }}>
                {note.text ? `${note.text} ` : ''}
                <Text style={{ color: app.tint, fontWeight: '800' }}>{note.action}</Text>
              </Text>
              <FontAwesome name="chevron-right" size={12} color={app.tint} />
            </Pressable>
          )}
          <Pressable onPress={onClose} hitSlop={6} style={({ pressed }) => ({ alignItems: 'center', paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}>
            <Text style={{ color: app.text, fontSize: 15.5, fontWeight: '700' }}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
