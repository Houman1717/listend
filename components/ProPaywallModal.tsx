import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { usePro } from '@/context/ProContext';
import { useRevenueCat } from '@/context/RevenueCatContext';
import { Image as ExpoImage } from 'expo-image';
import { useAlbums } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { CoverFan, fanCovers } from '@/components/CoverFan';
import { useCoverCard } from '@/hooks/useCoverColors';
import { useEffect, useState } from 'react';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';
import { capture } from '@/lib/analytics';

// ─── Colour palettes ──────────────────────────────────────────────────────────

const DARK = {
  bg:       '#0F0A07',
  surface:  '#241811',
  elevated: '#33231A',
  accent:   '#D4A017',
  text:     '#F5ECD8',
  subtext:  '#C0A080',
  onAccent: '#1A0F0A',
};

// ─── Static data ──────────────────────────────────────────────────────────────

// The four reasons to pay, as big tiles. Only things no free screen or
// share slide already gives away.
const HERO_FEATURES = [
  { icon: 'bar-chart', title: 'All-time stats',       sub: 'Genres, decades, streaks and how you rate vs everyone' },
  { icon: 'calendar',  title: 'Month by month',       sub: 'Every month, and your full Year in Review' },
  { icon: 'users',     title: 'Compare with friends', sub: 'Your taste match, albums in common, who rates higher' },
  { icon: 'magic',     title: 'Pro story slides',     sub: 'Your milestones slide, in your own theme colours' },
];

const EXTRA_FEATURES: { icon: string; label: string; isIonicon?: boolean }[] = [
  { icon: 'list',             label: 'Unlimited playlists' },
  { icon: 'random',           label: 'Flip a Record every hour' },
  { icon: 'checkmark-circle', label: 'Gold verified tick', isIonicon: true },
];

/** Everything in Pro: the Pro settings page, and the thank-you after buying. */
export const PRO_FEATURES = [
  { icon: 'bar-chart',        label: 'All-Time Stats',        sub: 'Genres, decades, streaks and how your ratings compare with everyone else' },
  { icon: 'calendar',         label: 'Month by Month',        sub: 'Monthly Stats and your full Year in Review' },
  { icon: 'users',            label: 'Compare with Friends',  sub: 'Your taste match, albums in common and who rates higher' },
  { icon: 'list',             label: 'Unlimited Playlists',   sub: 'Make as many as you like' },
  { icon: 'random',           label: 'Flip Every Hour',       sub: 'Every hour, instead of every 12 hours' },
  { icon: 'paint-brush',      label: 'Your Own Colours',      sub: 'Match your profile, or the whole app, to a colour or any album cover' },
  { icon: 'circle-o',         label: 'Profile Ring',          sub: 'A ring in your theme colour round your profile picture, everywhere it shows' },
  { icon: 'checkmark-circle', label: 'Pro Verified Tick',     sub: 'A gold tick next to your name, on your profile and reviews', isIonicon: true },
];

// "Save 40%" for the annual plan against 12 months of the monthly one.
function annualSavingPercent(packages: PurchasesPackage[]): number | null {
  const annual  = packages.find(p => p.packageType === 'ANNUAL');
  const monthly = packages.find(p => p.packageType === 'MONTHLY');
  if (!annual || !monthly || monthly.product.price <= 0) return null;
  const pct = Math.round((1 - annual.product.price / (monthly.product.price * 12)) * 100);
  return pct > 0 ? pct : null;
}

function periodSuffix(pkg: PurchasesPackage): string {
  return pkg.packageType === 'ANNUAL' ? '/year' : pkg.packageType === 'MONTHLY' ? '/month' : '';
}

function planName(pkg: PurchasesPackage): string {
  return pkg.packageType === 'ANNUAL' ? 'yearly' : pkg.packageType === 'MONTHLY' ? 'monthly' : pkg.identifier;
}

// "7 days", "1 week", "1 month" from a free intro offer, or null when the
// product has no free trial. Paid intro prices are not treated as a trial.
function freeTrialLength(pkg: PurchasesPackage): string | null {
  const intro = pkg.product.introPrice;
  if (!intro || intro.price !== 0 || intro.periodNumberOfUnits <= 0) return null;
  const n = intro.periodNumberOfUnits;
  const unit = intro.periodUnit.toLowerCase();
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

/** A tiny profile in one cover's colours, to show what Album theme does. */
function MiniProfile({ url }: { url: string }) {
  const c = useCoverCard(url, true);
  return (
    <View style={[s.mini, { backgroundColor: c.bg }]}>
      <ExpoImage source={{ uri: url }} style={s.miniArt} contentFit="cover" cachePolicy="disk" />
      <View style={[s.miniLine, { width: '62%', backgroundColor: c.text }]} />
      <View style={[s.miniLine, { width: '40%', backgroundColor: c.subtext }]} />
    </View>
  );
}

/** What they see once Pro is on: a thank-you, and everything they now have. */
function Thanks({ c, covers, restored, onDone }: { c: typeof DARK; covers: string[]; restored: boolean; onDone: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false} bounces={false}>
        <View style={[s.hero, { backgroundColor: c.accent, paddingTop: 22 }]}>
          {covers.length >= 3
            ? <CoverFan covers={covers} size={104} ring={c.accent} style={{ marginBottom: 14 }} />
            : <View style={[s.iconCircle, { backgroundColor: c.onAccent }]}>
                <FontAwesome name="star" size={28} color={c.accent} />
              </View>}
          <Text style={[s.proName, { color: c.onAccent }]}>Listend Pro</Text>
          <Text style={[s.bigTitle, { color: c.onAccent }]} accessibilityRole="header">
            {restored ? 'Welcome back\nto Pro' : 'Thank you,\nseriously'}
          </Text>
          <Text style={[s.heroSub, { color: c.onAccent }]}>
            {restored
              ? 'Thank you for sticking with Listend.\nI really appreciate it.'
              : 'Every person who gets Pro helps me keep building Listend. I really appreciate it.'}
          </Text>
          <Text style={[s.signed, { color: c.onAccent }]}>Houman</Text>
        </View>

        <View style={[s.card, { backgroundColor: c.surface, gap: 16 }]}>
          <Text style={[s.cardTitle, { color: c.text }]}>What you’ve got now</Text>
          {PRO_FEATURES.map(f => (
            <View key={f.label} style={s.gotRow} accessible accessibilityLabel={`${f.label}. ${f.sub}`}>
              <View style={[s.gotIcon, { backgroundColor: c.accent }]}>
                {f.isIonicon
                  ? <Ionicons name={f.icon as any} size={19} color={c.onAccent} />
                  : <FontAwesome name={f.icon as any} size={15} color={c.onAccent} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.tileTitle, { color: c.text }]}>{f.label}</Text>
                <Text style={[s.gotSub, { color: c.subtext }]}>{f.sub}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={{ backgroundColor: c.bg, paddingBottom: Math.max(insets.bottom, 14) }}>
        <Pressable
          onPress={onDone}
          accessibilityRole="button"
          style={({ pressed }) => [s.ctaBtn, { backgroundColor: c.accent, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[s.ctaText, { color: c.onAccent }]}>Start exploring</Text>
        </Pressable>
      </View>
    </>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export function ProPaywallModal() {
  const { paywallVisible, paywallSource, hidePaywall, markProActive } = usePro();
  const { offerings, purchasePackage, restorePurchases, isLoading, offeringsError } = useRevenueCat();
  // Always the dark look, in light mode too: it's a moment, like the Year in Review banner.
  const c = DARK;
  const insets = useSafeAreaInsets();
  const { loggedAlbums } = useAlbums();

  const [purchasing, setPurchasing] = useState(false);
  // Set once Pro is theirs: the page turns into a thank-you instead of closing.
  const [thanks, setThanks] = useState<'bought' | 'restored' | null>(null);
  // Cleared on opening, not closing, or the plans flash up as it slides away.
  useEffect(() => { if (paywallVisible) setThanks(null); }, [paywallVisible]);
  const [selectedPkg, setSelectedPkg] = useState<PurchasesPackage | null>(null);

  const packages   = offerings?.current?.availablePackages ?? [];
  const activePkg  = selectedPkg
    ?? packages.find(p => p.packageType === 'ANNUAL')
    ?? packages[0]
    ?? null;
  const savingPct  = annualSavingPercent(packages);

  // Product ids whose free trial this user can actually get. Apple only gives
  // a trial once per subscription group, so on iOS we ask RevenueCat; when it
  // can't tell (UNKNOWN), we show normal pricing rather than promise a trial.
  // Google Play leaves the offer out for people who aren't eligible, so on
  // Android a free intro price on the product is the answer.
  const [trialEligible, setTrialEligible] = useState<Record<string, boolean>>({});
  const productIds = packages.map(p => p.product.identifier).join(',');
  useEffect(() => {
    if (!paywallVisible || !productIds) return;
    const withTrial = packages.filter(p => freeTrialLength(p)).map(p => p.product.identifier);
    if (!withTrial.length) { setTrialEligible({}); return; }
    if (Platform.OS !== 'ios') {
      setTrialEligible(Object.fromEntries(withTrial.map(id => [id, true])));
      return;
    }
    let live = true;
    Purchases.checkTrialOrIntroductoryPriceEligibility(withTrial)
      .then(res => {
        if (!live) return;
        const ELIGIBLE = Purchases.INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE;
        setTrialEligible(Object.fromEntries(withTrial.map(id => [id, res[id]?.status === ELIGIBLE])));
      })
      .catch(() => { if (live) setTrialEligible({}); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paywallVisible, productIds]);

  const trialFor = (pkg: PurchasesPackage | null) =>
    pkg && trialEligible[pkg.product.identifier] ? freeTrialLength(pkg) : null;
  const activeTrial = trialFor(activePkg);

  function close() {
    if (!thanks) capture('paywall_closed', { source: paywallSource });
    hidePaywall();
  }

  // The user's own top covers and numbers, so the pitch is about their music.
  const covers = fanCovers(loggedAlbums);
  const rated = loggedAlbums.filter(a => effectiveRating(a) > 0);
  const mine = {
    count: new Set(loggedAlbums.map(a => a.id)).size,
    artists: new Set(loggedAlbums.map(a => a.artist)).size,
    avg: rated.length ? (rated.reduce((t, a) => t + effectiveRating(a), 0) / rated.length).toFixed(1) : '',
  };

  async function handlePurchase() {
    if (!activePkg) return;
    const props = {
      source: paywallSource,
      plan: planName(activePkg),
      product_id: activePkg.product.identifier,
      price: activePkg.product.price,
      currency: activePkg.product.currencyCode,
      free_trial: !!activeTrial,
    };
    capture('purchase_started', props);
    setPurchasing(true);
    const result = await purchasePackage(activePkg);
    setPurchasing(false);
    if (result.status === 'purchased') {
      capture('purchase_completed', props);
      markProActive();
      setThanks('bought');
    } else if (result.status === 'cancelled') {
      capture('purchase_cancelled', props);
    } else if (result.status === 'no_entitlement') {
      capture('purchase_failed', { ...props, reason: 'no_entitlement' });
      Alert.alert(
        'Almost there',
        'Your payment went through but Pro hasn’t switched on yet. Tap Restore to unlock it.',
      );
    } else {
      capture('purchase_failed', { ...props, reason: result.code ?? 'unknown' });
      Alert.alert(
        'Purchase didn’t go through',
        'Please try again. If you were charged, tap Restore to unlock Pro.',
      );
    }
  }

  async function handleRestore() {
    setPurchasing(true);
    const success = await restorePurchases();
    setPurchasing(false);
    capture('restore_tapped', { source: paywallSource, restored: success });
    if (success) {
      markProActive();
      setThanks('restored');
    } else {
      Alert.alert('No purchases found', 'We could not find any previous Pro purchases to restore.');
    }
  }

  return (
    <Modal
      visible={paywallVisible}
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={close}>
      {/* Dark icons on the gold */}
      <StatusBar style="dark" />

      <View style={[s.screen, { backgroundColor: c.bg }]}>
          {/* Stays gold behind the clock while the page scrolls */}
          <View style={{ height: insets.top, backgroundColor: c.accent }} />

          {/* Above the scroll, so there's always a way out */}
          <Pressable
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={10}
            style={[s.close, { top: insets.top + 8, backgroundColor: c.text }]}>
            <Ionicons name="close" size={20} color={c.onAccent} />
          </Pressable>

          {thanks ? <Thanks c={c} covers={covers} restored={thanks === 'restored'} onDone={close} /> : <>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false} bounces={false}>
            {/* ── Hero: the user's own covers on solid gold, like the top of their profile ── */}
            <View style={[s.hero, { backgroundColor: c.accent, paddingTop: 22 }]}>
              {covers.length >= 3
                ? <CoverFan covers={covers} size={104} ring={c.accent} style={{ marginBottom: 14 }} />
                : <View style={[s.iconCircle, { backgroundColor: c.onAccent }]}>
                    <FontAwesome name="star" size={28} color={c.accent} />
                  </View>}
              <Text style={[s.proName, { color: c.onAccent }]}>Listend Pro</Text>
              <Text style={[s.bigTitle, { color: c.onAccent }]}>Know your taste{'\n'}inside out</Text>
              <Text style={[s.heroSub, { color: c.onAccent }]}>Every stat, on every album you’ve ever logged.</Text>
            </View>

            {/* ── Their real numbers (it used to show a made-up 247 albums) ── */}
            {mine.count >= 3 && (
              <View style={[s.card, { backgroundColor: c.surface }]}>
                <Text style={[s.cardTitle, { color: c.text }]}>Your Listend so far</Text>
                <View style={s.yourRow}>
                  {[[mine.count, 'albums'], [mine.artists, 'artists'], [mine.avg || '—', 'avg rating']].map(([value, label]) => (
                    <View key={label} style={{ flex: 1 }}>
                      <Text style={[s.yourValue, { color: c.accent }]}>{value}</Text>
                      <Text style={[s.yourLabel, { color: c.subtext }]}>{label}</Text>
                    </View>
                  ))}
                </View>
                <Text style={[s.yourHint, { color: c.text }]}>Pro turns these into the full picture.</Text>
              </View>
            )}

            {/* ── What you get: four big tiles ── */}
            <View style={s.grid}>
              {HERO_FEATURES.map(f => (
                <View key={f.title} style={[s.tile, { backgroundColor: c.surface }]}>
                  <View style={[s.tileIcon, { backgroundColor: c.accent }]}>
                    <FontAwesome name={f.icon as any} size={16} color={c.onAccent} />
                  </View>
                  <Text style={[s.tileTitle, { color: c.text }]}>{f.title}</Text>
                  <Text style={[s.tileSub, { color: c.subtext }]}>{f.sub}</Text>
                </View>
              ))}
            </View>

            {/* ── Themes: their own top albums as profiles ── */}
            <View style={[s.card, { backgroundColor: c.surface }]}>
              <Text style={[s.cardTitle, { color: c.text }]}>Your profile in any album’s colours</Text>
              <Text style={[s.tileSub, { color: c.subtext }]}>Pick a cover and your profile or the whole app matches it, or choose from 14 more themes.</Text>
              {covers.length >= 3 && (
                <View style={s.minis}>{covers.map(url => <MiniProfile key={url} url={url} />)}</View>
              )}
            </View>

            {/* ── And the rest ── */}
            <View style={[s.card, { backgroundColor: c.surface, gap: 14 }]}>
              <Text style={[s.cardTitle, { color: c.text }]}>Also in Pro</Text>
              {EXTRA_FEATURES.map(f => (
                <View key={f.label} style={s.extraRow}>
                  <View style={s.extraIcon}>
                    {f.isIonicon
                      ? <Ionicons name={f.icon as any} size={19} color={c.accent} />
                      : <FontAwesome name={f.icon as any} size={16} color={c.accent} />}
                  </View>
                  <Text style={[s.extraLabel, { color: c.text }]}>{f.label}</Text>
                </View>
              ))}
            </View>
          </ScrollView>

          {/* ── Pinned footer: plans + CTA are always visible without scrolling ── */}
          <View style={[s.footer, { backgroundColor: c.bg, paddingBottom: Math.max(insets.bottom, 10) }]}>
            {isLoading ? (
              <ActivityIndicator color={c.accent} style={{ marginVertical: 24 }} />
            ) : packages.length > 0 ? (
              <>
                <View style={s.packageList}>
                  {packages.map(pkg => {
                    const isActive = activePkg?.identifier === pkg.identifier;
                    const isAnnual = pkg.packageType === 'ANNUAL';
                    return (
                      <Pressable
                        key={pkg.identifier}
                        onPress={() => setSelectedPkg(pkg)}
                        style={[
                          s.packageCard,
                          {
                            backgroundColor: isActive ? c.elevated : c.surface,
                            borderColor: isActive ? c.accent : c.surface,
                          },
                        ]}>
                        {isAnnual && savingPct !== null && (
                          <View style={[s.saveBadge, { backgroundColor: c.accent }]}>
                            <Text style={[s.saveBadgeText, { color: c.onAccent }]}>Save {savingPct}%</Text>
                          </View>
                        )}
                        <Text style={[s.packageTitle, { color: isActive ? c.text : c.subtext }]}>
                          {isAnnual ? 'Yearly' : pkg.packageType === 'MONTHLY' ? 'Monthly' : pkg.product.title}
                        </Text>
                        <Text style={[s.packagePrice, { color: isActive ? c.accent : c.subtext }]}>
                          {pkg.product.priceString}
                          <Text style={s.packagePeriod}>{periodSuffix(pkg)}</Text>
                        </Text>
                        {trialFor(pkg) ? (
                          <Text style={[s.packageSub, { color: c.accent, fontWeight: '700' }]}>
                            {trialFor(pkg)} free
                          </Text>
                        ) : isAnnual && pkg.product.pricePerMonthString ? (
                          <Text style={[s.packageSub, { color: c.subtext }]}>
                            {pkg.product.pricePerMonthString}/month
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>

                <Pressable
                  style={({ pressed }) => [s.ctaBtn, { backgroundColor: c.accent, opacity: pressed || purchasing ? 0.8 : 1 }]}
                  onPress={handlePurchase}
                  disabled={purchasing}>
                  {purchasing
                    ? <ActivityIndicator color={c.onAccent} />
                    : <Text style={[s.ctaText, { color: c.onAccent }]}>
                        {activeTrial
                          ? `Try ${activeTrial} free`
                          : `Start Pro for ${activePkg?.product.priceString ?? ''}${activePkg ? periodSuffix(activePkg) : ''}`}
                      </Text>}
                </Pressable>

                <Text style={[s.renewText, { color: c.subtext }]}>
                  {activeTrial && activePkg
                    ? `${activeTrial} free, then ${activePkg.product.priceString}${periodSuffix(activePkg)}. Cancel in Settings before the trial ends and you won’t be charged.`
                    : 'Renews automatically. Cancel anytime in Settings.'}
                </Text>
              </>
            ) : (
              <View style={[s.priceBlock, { backgroundColor: c.surface }]}>
                <Text style={[s.priceLabel,  { color: c.subtext }]}>Listend Pro</Text>
                <Text style={[s.priceAmount, { color: c.accent }]}>Coming Soon</Text>
                <Text style={[s.priceSub,    { color: c.subtext }]}>
                  Subscription pricing will be announced shortly
                </Text>
                {/* Shown in production too. A misconfigured store is invisible
                    otherwise — every failure looked like a deliberate "Coming
                    Soon", including a whole platform that could never load
                    products. Users only ever see this line when something is
                    genuinely wrong, so a quiet diagnostic beats silence. */}
                {offeringsError ? (
                  <Text style={[s.priceSub, { color: c.subtext, marginTop: 8, fontSize: 11, opacity: 0.7 }]}>
                    {offeringsError}
                  </Text>
                ) : null}
              </View>
            )}

            {/* ── Restore + legal links (legal required by App Store guideline 3.1.2) ── */}
            <View style={s.legalRow}>
              {packages.length > 0 && (
                <>
                  <Pressable onPress={handleRestore} disabled={purchasing}>
                    <Text style={[s.legalLink, { color: c.subtext }]}>Restore</Text>
                  </Pressable>
                  <Text style={[s.legalSep, { color: c.subtext }]}>·</Text>
                </>
              )}
              <Pressable onPress={() => Linking.openURL('https://listend.uk/privacy')}>
                <Text style={[s.legalLink, { color: c.subtext }]}>Privacy</Text>
              </Pressable>
              <Text style={[s.legalSep, { color: c.subtext }]}>·</Text>
              <Pressable onPress={() => Linking.openURL('https://listend.uk/terms')}>
                <Text style={[s.legalLink, { color: c.subtext }]}>Terms</Text>
              </Pressable>
            </View>
          </View>
          </>}
      </View>
    </Modal>
  );
}

// ─── Layout-only styles (no colours) ─────────────────────────────────────────

const s = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { paddingBottom: 20, gap: 12 },
  close: {
    position: 'absolute', right: 16, zIndex: 5, width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
  },

  hero:       { alignItems: 'center', paddingBottom: 26, paddingHorizontal: 24, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, marginBottom: 4 },
  iconCircle: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  proName:    { fontSize: 17, fontWeight: '800', letterSpacing: -0.4 },
  bigTitle:   { fontSize: 36, fontWeight: '900', letterSpacing: -1.4, lineHeight: 39, textAlign: 'center', marginTop: 4, marginBottom: 8 },
  heroSub:    { fontSize: 15, fontWeight: '600', textAlign: 'center', lineHeight: 20 },

  card:      { marginHorizontal: 16, borderRadius: 18, padding: 16 },
  cardTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.4 },
  yourRow:   { flexDirection: 'row', marginTop: 10 },
  yourValue: { fontSize: 28, fontWeight: '900', letterSpacing: -0.8 },
  yourLabel: { fontSize: 13, fontWeight: '500', marginTop: 1 },
  yourHint:  { fontSize: 14, fontWeight: '700', marginTop: 12 },

  grid:      { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingHorizontal: 16 },
  tile:      { flexGrow: 1, flexBasis: '45%', borderRadius: 18, padding: 14 },
  tileIcon:  { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  tileTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  tileSub:   { fontSize: 13, lineHeight: 18, marginTop: 3 },

  minis:    { flexDirection: 'row', gap: 10, marginTop: 14 },
  mini:     { flex: 1, borderRadius: 14, alignItems: 'center', paddingVertical: 14, gap: 7 },
  miniArt:  { width: 48, height: 48, borderRadius: 24, marginBottom: 3 },
  miniLine: { height: 6, borderRadius: 3 },

  extraRow:   { flexDirection: 'row', alignItems: 'center', gap: 10 },
  extraIcon:  { width: 22, alignItems: 'center' },
  extraLabel: { fontSize: 15, fontWeight: '600', flex: 1 },

  signed:  { fontSize: 17, fontWeight: '800', letterSpacing: -0.4, marginTop: 10 },
  gotRow:  { flexDirection: 'row', alignItems: 'center', gap: 12 },
  gotIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  gotSub:  { fontSize: 13, lineHeight: 18, marginTop: 1 },

  footer:      { paddingTop: 16 },
  packageList: { flexDirection: 'row', paddingHorizontal: 16, gap: 10 },
  packageCard: { flex: 1, paddingTop: 15, paddingBottom: 12, paddingHorizontal: 12, borderRadius: 18, borderWidth: 2.5, alignItems: 'center' },
  packageTitle:  { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  packageSub:    { fontSize: 12, marginTop: 2 },
  packagePrice:  { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  packagePeriod: { fontSize: 13, fontWeight: '500', letterSpacing: 0 },
  saveBadge:     { position: 'absolute', top: -11, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 3 },
  saveBadgeText: { fontSize: 11, fontWeight: '800' },

  priceBlock:  { marginHorizontal: 16, padding: 20, borderRadius: 18, alignItems: 'center' },
  priceLabel:  { fontSize: 13, marginBottom: 6 },
  priceAmount: { fontSize: 28, fontWeight: '800', letterSpacing: -0.6 },
  priceSub:    { fontSize: 12, marginTop: 6, textAlign: 'center' },

  ctaBtn:    { marginTop: 12, marginHorizontal: 16, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  ctaText:   { fontSize: 17, fontWeight: '800', letterSpacing: -0.2 },
  renewText: { fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: 9, paddingHorizontal: 24 },

  legalRow:  { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, paddingTop: 8 },
  legalLink: { fontSize: 12, textDecorationLine: 'underline' },
  legalSep:  { fontSize: 12 },
});
