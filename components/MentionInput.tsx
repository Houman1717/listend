import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useAuth } from '@/context/AuthContext';
import { avatarColor } from '@/components/ReviewComments';
import { insertMention, loadMentionContext, suggestMentions, typedMention } from '@/lib/mentions';
import type { MemberRow } from '@/lib/memberSearch';

/**
 * A TextInput for reviews: typing "@" offers people to mention, in a strip
 * above the box (below it would sit under the keyboard).
 *
 * Returns the strip and the input as siblings with no wrapper, so the input's
 * onLayout still measures against the caller's own container.
 */
export function MentionInput({ value, onChangeText, colors, ...props }: TextInputProps & {
  value: string;
  onChangeText: (text: string) => void;
  colors: { text: string; subtext: string; border?: string; surface?: string };
}) {
  const { user } = useAuth();
  const [cursor, setCursor]       = useState(value.length);
  const [focused, setFocused]     = useState(false);
  const [people, setPeople]       = useState<MemberRow[]>([]);
  // Set for one render after an insert mid-text, or the cursor jumps to the end.
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>();

  const typed = focused ? typedMention(value, cursor) : null;

  useEffect(() => {
    if (typed === null || !user?.id) { setPeople([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const list = await suggestMentions(typed, await loadMentionContext(user.id));
        if (!cancelled) setPeople(list);
      } catch (e: any) {
        if (!cancelled) setPeople([]);
        console.warn('[MentionInput]', e?.message ?? e);
      }
    }, typed ? 200 : 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [typed, user?.id]);

  function pick(username: string) {
    const next = insertMention(value, cursor, username);
    if (props.maxLength && next.text.length > props.maxLength) return;
    onChangeText(next.text);
    setCursor(next.cursor);
    if (next.cursor < next.text.length) setSelection({ start: next.cursor, end: next.cursor });
    setPeople([]);
  }

  return (
    <>
      {typed !== null && people.length > 0 && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          style={s.strip}
          contentContainerStyle={s.stripContent}>
          {people.map(p => (
            <Pressable
              key={p.id}
              onPress={() => pick(p.username!)}
              accessibilityLabel={`Mention ${p.username}`}
              style={({ pressed }) => [s.chip, {
                backgroundColor: colors.surface ?? 'rgba(212,160,23,0.1)',
                borderColor: colors.border ?? 'rgba(212,160,23,0.35)',
                opacity: pressed ? 0.6 : 1,
              }]}>
              {p.avatar_url ? (
                <ExpoImage source={{ uri: p.avatar_url }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[s.avatar, { backgroundColor: avatarColor(p.username!) }]}>
                  <Text style={s.avatarLetter}>{p.username![0].toUpperCase()}</Text>
                </View>
              )}
              <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>@{p.username}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <TextInput
        {...props}
        value={value}
        onChangeText={onChangeText}
        selection={selection}
        onSelectionChange={e => {
          setCursor(e.nativeEvent.selection.end);
          setSelection(undefined);
          props.onSelectionChange?.(e);
        }}
        onFocus={e => { setFocused(true); props.onFocus?.(e); }}
        onBlur={e => { setFocused(false); props.onBlur?.(e); }}
      />
    </>
  );
}

const s = StyleSheet.create({
  strip: { flexGrow: 0, marginTop: 8 },
  stripContent: { gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingLeft: 5, paddingRight: 11, borderRadius: 18, borderWidth: 1 },
  avatar: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  avatarLetter: { color: '#fff', fontSize: 11, fontWeight: '700' },
  name: { fontSize: 13, fontWeight: '600', maxWidth: 160 },
});
