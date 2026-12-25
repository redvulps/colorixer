// Native modules the screens use, replaced for Jest
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(() => Promise.resolve(true)),
  getStringAsync: jest.fn(() => Promise.resolve('')),
}));
jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success' },
}));
// There is no GPU under Jest: the view gets a drawing context that cannot do anything
jest.mock('expo-gl', () => ({
  GLView: ({ onContextCreate }: { onContextCreate: (gl: object) => void }) => {
    require('react').useEffect(() => onContextCreate({}), []);
    return null;
  },
}));
