import React from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useClientOnlyValue } from '@/components/useClientOnlyValue';
import { useNotifications } from '@/context/NotificationsContext';
import { useAppColors, useProfileColors, type AppColors } from '@/hooks/useAppColors';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

// The tab you're on sits in a solid accent pill, like the active chips everywhere
// else in the app; the rest are outlines. The dot (Listend only) means something
// is unread, and the profile header's own dots then say what.
function TabIcon({ icon, activeIcon = icon, focused, color, dot, colors }: {
  icon: IconName;
  activeIcon?: IconName;
  focused: boolean;
  color: string;
  /** Page background, drawn round the dot to lift it off the icon. */
  dot?: string | null;
  colors: AppColors;
}) {
  return (
    <View style={[s.pill, focused && { backgroundColor: colors.tint }]}>
      <MaterialCommunityIcons name={focused ? activeIcon : icon} size={25} color={focused ? colors.onTint : color} />
      {!!dot && <View style={[s.dot, focused ? { backgroundColor: colors.onTint, borderColor: colors.tint } : { backgroundColor: colors.tint, borderColor: dot }]} />}
    </View>
  );
}

const s = StyleSheet.create({
  pill:   { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  dot:    { position: 'absolute', top: 1, right: 12, width: 11, height: 11, borderRadius: 6, borderWidth: 2 },
});

// The library's row is 49 tall and ours needs 60: on a phone with a home bar the
// names run into the spare room there, but over Android's own buttons, or on an
// iPhone with a home button, there is none and they were cut off.
const ROW_HEIGHT = 64;

export default function TabLayout() {
  const { bottom } = useSafeAreaInsets();
  const barHeight = Platform.OS === 'android' || bottom === 0 ? { height: ROW_HEIGHT + bottom } : null;
  const colors = useAppColors();
  const profile = useProfileColors();
  const { unreadCount, unreadDMCount } = useNotifications();
  const hasUnread = unreadCount + unreadDMCount > 0;

  return (
    <Tabs
      screenOptions={{
        tabBarLabelPosition: 'below-icon',
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.subtext,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopWidth: 0,
          elevation: 0,
          ...barHeight,
        },
        tabBarItemStyle: { paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', marginTop: 3 },
        headerStyle: {
          backgroundColor: colors.background,
        },
        headerTintColor: colors.text,
        headerTitleAlign: 'left',
        headerTitleStyle: { fontSize: 24, fontWeight: '800', letterSpacing: -0.8 },
        headerShadowVisible: false,
        headerShown: useClientOnlyValue(false, true),
      }}>

      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="home-variant-outline" activeIcon="home-variant" colors={colors} focused={focused} color={color} />,
          headerTitle: 'Listend',
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="magnify" colors={colors} focused={focused} color={color} />,
          headerTitle: 'Search',
        }}
      />
      <Tabs.Screen
        name="discover"
        options={{
          title: 'Discover',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="compass-outline" activeIcon="compass" colors={colors} focused={focused} color={color} />,
          headerTitle: 'Discover',
        }}
      />
      <Tabs.Screen
        name="listend"
        options={{
          title: 'Listend',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="headphones" colors={profile} focused={focused} color={color} dot={hasUnread ? profile.background : null} />,
          headerTitle: 'Listend',
          // The bar wears the profile's colour while you're on it.
          tabBarActiveTintColor: profile.text,
          tabBarInactiveTintColor: profile.subtext,
          tabBarStyle: { backgroundColor: profile.background, borderTopWidth: 0, elevation: 0, ...barHeight },
          // headerRight is injected dynamically from listend.tsx via useNavigation().setOptions
        }}
      />

      {/* Hidden legacy screens */}
      <Tabs.Screen name="two" options={{ href: null }} />
      <Tabs.Screen name="lists" options={{ href: null }} />
    </Tabs>
  );
}
