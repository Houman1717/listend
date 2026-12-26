import { useEffect, useMemo, useState } from 'react';
import { Text } from 'react-native';
import { lookupMention, mentionCandidates, resolveMentions, splitMentions } from '@/lib/mentions';
import { useAppColors } from '@/hooks/useAppColors';

/**
 * A review's text with its @mentions tappable. Render it inside the <Text> that
 * styles the review. Names that aren't real accounts stay plain text.
 *
 * `onPress` gets the username. Inside a Modal, close it before navigating.
 */
export function MentionText({ text, onPress, color: colorProp }: {
  text: string;
  onPress: (username: string) => void;
  color?: string;
}) {
  const app = useAppColors();
  const color = colorProp ?? app.tint;
  const names = useMemo(() => mentionCandidates(text), [text]);
  const [, refresh] = useState(0);

  useEffect(() => {
    if (names.every(n => lookupMention(n) !== undefined)) return;
    let cancelled = false;
    resolveMentions(names).then(() => { if (!cancelled) refresh(n => n + 1); });
    return () => { cancelled = true; };
  }, [names]);

  if (!names.length) return <>{text}</>;
  return (
    <>
      {splitMentions(text, lookupMention).map((part, i) => part.username ? (
        <Text
          key={i}
          style={{ color, fontWeight: '700' }}
          accessibilityRole="link"
          suppressHighlighting
          onPress={e => { e.stopPropagation?.(); onPress(part.username!); }}>
          {part.text}
        </Text>
      ) : part.text)}
    </>
  );
}
