import {
  Modal,
  View,
  Text,
  Pressable,
  StyleSheet,
  ScrollView,
  SafeAreaView,
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { usePro } from '@/context/ProContext';
import { useRevenueCat } from '@/context/RevenueCatContext';
import { Image as ExpoImage } from 'expo-image';
import { useAlbums } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { PRO_THEMES } from '@/lib/proThemes';
import { useEffect, useState } from 'react';
import Purchases, { type PurchasesPackage } from 'react-native-purchases';
import { capture } from '@/lib/analytics';

// ─── Colour palettes ──────────────────────────────────────────────────────────

const DARK = {
  bg:            '#0F0A07',
  surface:       '#1A1200',
  surface2:      '#2A1E00',
  surfaceActive: '#221800',
  border:        '#3A2818',
  accent:        '#D4A017',
  accentLight:   '#E8B830',
  accentDark:    '#B8880F',
  text:          '#F5ECD8',
  textMuted:     '#A08060',
  textDim:       '#6B4C35',
  textDimmer:    '#4A3020',
  onAccent:      '#0F0A07',
  bulletText:    '#C0A070',
};

// ─── Static data ──────────────────────────────────────────────────────────────

const PREVIEW_THEME_KEYS = ['ocean', 'rose', 'violet', 'midnight'];
const PREVIEW_THEMES = PRO_THEMES.filter(t => PREVIEW_THEME_KEYS.includes(t.key));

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
  { icon: 'paint-brush',      label: 'Profile themes' },
  { icon: 'checkmark-circle', label: 'Gold verified tick', isIonicon: true },
];

export const PRO_FEATURES = [
  { icon: 'bar-chart',        label: 'All-Time Stats',        sub: 'Genres, decades, streaks and how your ratings compare with everyone else' },
  { icon: 'calendar',         label: 'Month by Month',        sub: 'Monthly Stats and your full Year in Review' },
  { icon: 'users',            label: 'Compare with Friends',  sub: 'Your taste match, albums in common and who rates higher' },
  { icon: 'list',             label: 'Unlimited Playlists',   sub: 'Create as many playlists as you like — free accounts are limited to 3' },
  { icon: 'random',           label: 'Flip Every Hour',       sub: 'Flip a Record every hour — free accounts are limited to once every 12 hours' },
  { icon: 'paint-brush',      label: 'Custom Profile Themes', sub: 'Match your profile to any album cover, or pick a colour' },
  { icon: 'checkmark-circle', label: 'Pro Verified Tick',     sub: 'Gold verified badge next to your name on every review', isIonicon: true },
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

// ─── Component ────────────────────────────────────────────────────────────────

export function ProPaywallModal() {
  const { paywallVisible, paywallSource, hidePaywall, markProActive } = usePro();
  const { offerings, purchasePackage, restorePurchases, isLoading, offeringsError } = useRevenueCat();
  // Always the dark look, in light mode too: it's a moment, like the Year in Review banner.
  const c = DARK;
  const { loggedAlbums } = useAlbums();

  const [purchasing, setPurchasing] = useState(false);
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
    capture('paywall_closed', { source: paywallSource });
    hidePaywall();
  }

  // The user's own top covers and numbers, so the pitch is about their music.
  const seen = new Set<string>();
  const fanCovers = [...loggedAlbums]
    .sort((a, b) => effectiveRating(b) - effectiveRating(a))
    .filter(a => a.artworkUrl && !seen.has(a.id) && seen.add(a.id))
    .slice(0, 3)
    .map(a => a.artworkUrl!.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/300x300bb.$1'));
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
      hidePaywall();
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
      hidePaywall();
    } else {
      Alert.alert('No purchases found', 'We could not find any previous Pro purchases to restore.');
    }
  }

  return (
    <Modal
      visible={paywallVisible}
      animationType="slide"
      onRequestClose={close}>

      <SafeAreaView style={[s.screen, { backgroundColor: c.bg }]}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
            {/* ── Hero: the user's own covers, fanned like the Year in Review banner ── */}
            <View style={s.hero2}>
              <View style={s.glow} />
              <Pressable onPress={close} style={s.closeAbs} hitSlop={10}>
                <Ionicons name="close" size={18} color={c.textMuted} />
              </Pressable>

              {fanCovers.length >= 3 ? (
                <View style={s.fan}>
                  {[
                    { i: 1, rotate: '-14deg', left: 0,   top: 18 },
                    { i: 2, rotate: '14deg',  left: 104, top: 18 },
                    { i: 0, rotate: '0deg',   left: 52,  top: 0 },
                  ].map(f => (
                    <View key={f.i} style={[s.fanCover, { left: f.left, top: f.top, transform: [{ rotate: f.rotate }] }]}>
                      <ExpoImage source={{ uri: fanCovers[f.i] }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
                    </View>
                  ))}
                  <View style={s.fanBadge}>
                    <FontAwesome name="star" size={13} color={c.onAccent} />
                  </View>
                </View>
              ) : (
                <View style={[s.iconCircle, { backgroundColor: c.surface2, borderColor: c.accent }]}>
                  <FontAwesome name="star" size={28} color={c.accent} />
                </View>
              )}

              <Text style={[s.eyebrow, { color: c.accent }]}>LISTEND PRO</Text>
              <Text style={[s.bigTitle, { color: c.text }]}>Know your taste{'\n'}inside out</Text>
              <Text style={[s.heroSub, { color: c.textMuted }]}>
                Every stat, on every album you’ve ever logged.
              </Text>
            </View>

            {/* ── Their real numbers (it used to show a made-up 247 albums) ── */}
            {mine.count >= 3 && (
              <View style={[s.yourCard, { borderColor: c.border }]}>
                <Text style={[s.cardEyebrow, { color: c.textMuted }]}>YOUR LISTEND SO FAR</Text>
                <View style={s.yourRow}>
                  <View style={s.yourStat}>
                    <Text style={[s.yourValue, { color: c.accent }]}>{mine.count}</Text>
                    <Text style={[s.yourLabel, { color: c.textMuted }]}>albums</Text>
                  </View>
                  <View style={s.yourStat}>
                    <Text style={[s.yourValue, { color: c.accent }]}>{mine.artists}</Text>
                    <Text style={[s.yourLabel, { color: c.textMuted }]}>artists</Text>
                  </View>
                  <View style={s.yourStat}>
                    <Text style={[s.yourValue, { color: c.accent }]}>{mine.avg || '—'}</Text>
                    <Text style={[s.yourLabel, { color: c.textMuted }]}>avg rating</Text>
                  </View>
                </View>
                <Text style={[s.yourHint, { color: c.text }]}>Pro turns these into the full picture.</Text>
              </View>
            )}

            {/* ── What you get: four big tiles ── */}
            <View style={s.grid}>
              {HERO_FEATURES.map(f => (
                <View key={f.title} style={[s.tile, { borderColor: c.border }]}>
                  <View style={[s.tileIcon, { backgroundColor: c.accent }]}>
                    <FontAwesome name={f.icon as any} size={16} color={c.onAccent} />
                  </View>
                  <Text style={[s.tileTitle, { color: c.text }]}>{f.title}</Text>
                  <Text style={[s.tileSub, { color: c.textMuted }]}>{f.sub}</Text>
                </View>
              ))}
            </View>

            {/* ── And the rest ── */}
            <Text style={[s.sectionLabel, { color: c.textDim }]}>ALSO IN PRO</Text>
            <View style={s.extraList}>
              {EXTRA_FEATURES.map(f => (
                <View key={f.label} style={s.extraRow}>
                  {f.isIonicon
                    ? <Ionicons name={f.icon as any} size={17} color={c.accent} />
                    : <FontAwesome name={f.icon as any} size={16} color={c.accent} />}
                  <Text style={[s.extraLabel, { color: c.text }]}>{f.label}</Text>
                  {f.label === 'Profile themes' && (
                    <View style={s.miniSwatches}>
                      {PREVIEW_THEMES.map(t => (
                        <View key={t.key} style={[s.miniSwatch, { backgroundColor: t.surface, borderColor: t.accent }]} />
                      ))}
                    </View>
                  )}
                </View>
              ))}
            </View>
          </ScrollView>

          {/* ── Pinned footer: plans + CTA are always visible without scrolling ── */}
          <View style={[s.footer, { backgroundColor: c.bg, borderTopColor: c.border }]}>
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
                            backgroundColor: isActive ? c.surfaceActive : c.surface,
                            borderColor: isActive ? c.accent : c.border,
                          },
                        ]}>
                        {isAnnual && savingPct !== null && (
                          <View style={[s.saveBadge, { backgroundColor: c.accent }]}>
                            <Text style={[s.saveBadgeText, { color: c.onAccent }]}>SAVE {savingPct}%</Text>
                          </View>
                        )}
                        <Text style={[s.packageTitle, { color: isActive ? c.text : c.textMuted }]}>
                          {isAnnual ? 'Yearly' : pkg.packageType === 'MONTHLY' ? 'Monthly' : pkg.product.title}
                        </Text>
                        <Text style={[s.packagePrice, { color: isActive ? c.accent : c.textMuted }]}>
                          {pkg.product.priceString}
                          <Text style={s.packagePeriod}>{periodSuffix(pkg)}</Text>
                        </Text>
                        {trialFor(pkg) ? (
                          <Text style={[s.packageSub, { color: c.accent, fontWeight: '700' }]}>
                            {trialFor(pkg)} free
                          </Text>
                        ) : isAnnual && pkg.product.pricePerMonthString ? (
                          <Text style={[s.packageSub, { color: c.textDim }]}>
                            {pkg.product.pricePerMonthString}/month
                          </Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>

                <Pressable
                  style={({ pressed }) => [s.ctaBtn, { opacity: pressed || purchasing ? 0.8 : 1 }]}
                  onPress={handlePurchase}
                  disabled={purchasing}>
                  <LinearGradient
                    colors={[c.accentLight, c.accent, c.accentDark]}
                    style={s.ctaGradient}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}>
                    {purchasing
                      ? <ActivityIndicator color={c.onAccent} />
                      : <Text style={[s.ctaText, { color: c.onAccent }]}>
                          {activeTrial
                            ? `Try ${activeTrial} free`
                            : `Start Pro — ${activePkg?.product.priceString ?? ''}${activePkg ? periodSuffix(activePkg) : ''}`}
                        </Text>
                    }
                  </LinearGradient>
                </Pressable>

                <Text style={[s.renewText, { color: c.textDim }]}>
                  {activeTrial && activePkg
                    ? `${activeTrial} free, then ${activePkg.product.priceString}${periodSuffix(activePkg)}. Cancel in Settings before the trial ends and you won’t be charged.`
                    : 'Renews automatically. Cancel anytime in Settings.'}
                </Text>
              </>
            ) : (
              <View style={[s.priceBlock, { backgroundColor: c.surface, borderColor: c.border }]}>
                <Text style={[s.priceLabel,  { color: c.textMuted }]}>Listend Pro</Text>
                <Text style={[s.priceAmount, { color: c.accent }]}>Coming Soon</Text>
                <Text style={[s.priceSub,    { color: c.textDim }]}>
                  Subscription pricing will be announced shortly
                </Text>
                {/* Shown in production too. A misconfigured store is invisible
                    otherwise — every failure looked like a deliberate "Coming
                    Soon", including a whole platform that could never load
                    products. Users only ever see this line when something is
                    genuinely wrong, so a quiet diagnostic beats silence. */}
                {offeringsError ? (
                  <Text style={[s.priceSub, { color: c.textDim, marginTop: 8, fontSize: 11, opacity: 0.7 }]}>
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
                    <Text style={[s.legalLink, { color: c.textDim }]}>Restore</Text>
                  </Pressable>
                  <Text style={[s.legalSep, { color: c.textDimmer }]}>·</Text>
                </>
              )}
              <Pressable onPress={() => Linking.openURL('https://listend.uk/privacy')}>
                <Text style={[s.legalLink, { color: c.textDim }]}>Privacy</Text>
              </Pressable>
              <Text style={[s.legalSep, { color: c.textDimmer }]}>·</Text>
              <Pressable onPress={() => Linking.openURL('https://listend.uk/terms')}>
                <Text style={[s.legalLink, { color: c.textDim }]}>Terms</Text>
              </Pressable>
            </View>
          </View>
      </SafeAreaView>
    </Modal>
  );
}

// ─── Layout-only styles (no colours) ─────────────────────────────────────────

const s = StyleSheet.create({
  screen: {
    flex: 1,
  },

  hero2:    { alignItems: 'center', paddingTop: 34, paddingBottom: 22, paddingHorizontal: 24, overflow: 'hidden' },
  glow:     { position: 'absolute', top: -120, width: 380, height: 380, borderRadius: 190, backgroundColor: '#D4A017', opacity: 0.13 },
  closeAbs: { position: 'absolute', top: 12, right: 18, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', zIndex: 5 },
  fan:      { width: 196, height: 124, marginBottom: 18 },
  fanCover: {
    position: 'absolute', width: 92, height: 92, borderRadius: 8, overflow: 'hidden', backgroundColor: '#2E2018',
    borderWidth: 1.5, borderColor: '#0F0A07',
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  fanBadge: {
    position: 'absolute', left: 82, top: 82, width: 32, height: 32, borderRadius: 16, backgroundColor: '#D4A017',
    alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#0F0A07', zIndex: 3,
  },
  eyebrow:  { fontSize: 12, fontWeight: '800', letterSpacing: 2 },
  bigTitle: { fontSize: 34, fontWeight: '900', letterSpacing: -1.2, lineHeight: 38, textAlign: 'center', marginTop: 6, marginBottom: 8 },

  yourCard:    { marginHorizontal: 20, borderRadius: 18, borderWidth: 1, padding: 16, backgroundColor: '#1C140E' },
  cardEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  yourRow:     { flexDirection: 'row', marginTop: 10 },
  yourStat:    { flex: 1 },
  yourValue:   { fontSize: 26, fontWeight: '900', letterSpacing: -0.6 },
  yourLabel:   { fontSize: 12, marginTop: 1 },
  yourHint:    { fontSize: 13.5, fontWeight: '700', marginTop: 12 },

  grid:      { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 20, marginTop: 14 },
  tile:      { width: '48%', flexGrow: 1, flexBasis: '45%', borderRadius: 18, borderWidth: 1, padding: 14, backgroundColor: '#1C140E' },
  tileIcon:  { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
  tileTitle: { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.2 },
  tileSub:   { fontSize: 12.5, lineHeight: 17, marginTop: 3 },

  extraList:    { paddingHorizontal: 20, gap: 12 },
  extraRow:     { flexDirection: 'row', alignItems: 'center', gap: 12 },
  extraLabel:   { fontSize: 14.5, fontWeight: '600', flex: 1 },
  miniSwatches: { flexDirection: 'row', gap: 4 },
  miniSwatch:   { width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  scroll: { paddingBottom: 24 },

  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 14,
  },

  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    borderWidth: 1.5,
  },
  heroSub: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },

  sectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 24,
    marginBottom: 12,
    paddingHorizontal: 24,
  },

  packageList: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 10,
  },
  packageCard: {
    flex: 1,
    paddingTop: 16,
    paddingBottom: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
  },
  packageTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  packageSub: {
    fontSize: 11,
    marginTop: 2,
  },
  packagePrice: {
    fontSize: 16,
    fontWeight: '700',
  },
  packagePeriod: {
    fontSize: 12,
    fontWeight: '400',
  },
  saveBadge: {
    position: 'absolute',
    top: -9,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  saveBadgeText: {
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  priceBlock: {
    marginTop: 24,
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1,
  },
  priceLabel:  { fontSize: 13, marginBottom: 6 },
  priceAmount: { fontSize: 28, fontWeight: '800', letterSpacing: 0.3 },
  priceSub:    { fontSize: 12, marginTop: 6, textAlign: 'center' },

  renewText: {
    fontSize: 11,
    textAlign: 'center',
    marginTop: 8,
  },

  ctaBtn: {
    marginTop: 12,
    marginHorizontal: 20,
    borderRadius: 14,
    overflow: 'hidden',
  },
  ctaGradient: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  ctaText: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 0.3,
  },

  legalRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
    paddingBottom: 4,
  },
  legalLink: { fontSize: 12, textDecorationLine: 'underline' },
  legalSep:  { fontSize: 12 },
});
