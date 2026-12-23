import React from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useClientOnlyValue } from '@/components/useClientOnlyValue';
import { useNotifications } from '@/context/NotificationsContext';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

// The tab you're on sits in a solid gold pill, like the active chips everywhere
// else in the app; the rest are outlines. The dot (Listend only) means something
// is unread, and the profile header's own dots then say what.
function TabIcon({ icon, activeIcon = icon, focused, color, dot }: {
  icon: IconName;
  activeIcon?: IconName;
  focused: boolean;
  color: string;
  /** Page background, drawn round the dot to lift it off the icon. */
  dot?: string | null;
}) {
  return (
    <View style={[s.pill, focused && s.pillOn]}>
      <MaterialCommunityIcons name={focused ? activeIcon : icon} size={25} color={focused ? '#1A0F0A' : color} />
      {!!dot && <View style={[s.dot, focused ? s.dotOn : { borderColor: dot }]} />}
    </View>
  );
}

const s = StyleSheet.create({
  pill:   { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: '#D4A017' },
  dot:    { position: 'absolute', top: 1, right: 12, width: 11, height: 11, borderRadius: 6, backgroundColor: '#D4A017', borderWidth: 2 },
  dotOn:  { backgroundColor: '#1A0F0A', borderColor: '#D4A017' },
});

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const { unreadCount, unreadDMCount } = useNotifications();
  const hasUnread = unreadCount + unreadDMCount > 0;

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.subtext,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopWidth: 0,
          elevation: 0,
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
          tabBarIcon: ({ color, focused }) => <TabIcon icon="home-variant-outline" activeIcon="home-variant" focused={focused} color={color} />,
          headerTitle: 'Listend',
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="magnify" focused={focused} color={color} />,
          headerTitle: 'Search',
        }}
      />
      <Tabs.Screen
        name="discover"
        options={{
          title: 'Discover',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="compass-outline" activeIcon="compass" focused={focused} color={color} />,
          headerTitle: 'Discover',
        }}
      />
      <Tabs.Screen
        name="listend"
        options={{
          title: 'Listend',
          tabBarIcon: ({ color, focused }) => <TabIcon icon="headphones" focused={focused} color={color} dot={hasUnread ? colors.background : null} />,
          headerTitle: 'Listend',
          // headerRight is injected dynamically from listend.tsx via useNavigation().setOptions
        }}
      />

      {/* Hidden legacy screens */}
      <Tabs.Screen name="two" options={{ href: null }} />
      <Tabs.Screen name="lists" options={{ href: null }} />
    </Tabs>
  );
}
