import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { View, Alert, Linking, ScrollView, StyleSheet } from 'react-native';

import Cell from '../components/Cell';
import { colors, layout, spacing } from '../config/constants';

const sections = [
  {
    title: 'Contact support',
    subtitle: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
    icon: 'help-buoy-outline',
    tintColor: colors.primary,
    onPress: async () => {
      try {
        await Linking.openURL('https://github.com/boburdv');
      } catch (error) {
        Alert.alert('Unable to open support', error.message);
      }
    },
  },
  {
    title: 'Firebase setup',
    subtitle: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
    icon: 'cloud-outline',
    tintColor: colors.teal,
    showForwardIcon: false,
    onPress: () => {
      Alert.alert(
        'Firebase setup',
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.'
      );
    },
  },
  {
    title: 'Troubleshooting',
    subtitle: 'Lorem ipsum dolor sit amet, consectetur adipiscing elit.',
    icon: 'construct-outline',
    tintColor: colors.pink,
    showForwardIcon: false,
    onPress: () => {
      Alert.alert(
        'Troubleshooting',
        'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor.'
      );
    },
  },
];

const Help = () => {
  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {sections.map((item) => (
          <View key={item.title} style={styles.card}>
            <Cell
              title={item.title}
              subtitle={item.subtitle}
              icon={item.icon}
              tintColor={item.tintColor}
              showForwardIcon={item.showForwardIcon}
              onPress={item.onPress}
            />
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#f3f7fc',
    flex: 1,
  },
  content: {
    gap: spacing.sm,
    paddingBottom: spacing.lg,
    paddingHorizontal: layout.pageInset,
    paddingTop: layout.pageTopInset,
  },
  card: {
    backgroundColor: 'white',
    borderRadius: layout.cardRadius,
    overflow: 'hidden',
  },
});

export default Help;
