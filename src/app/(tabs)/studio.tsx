import { Redirect } from 'expo-router';

import { useLayout } from '@/src/hooks/useLayout';
import { StudioScreen } from '@/src/screens/StudioScreen';

export default function StudioTab() {
  // Tablets and wide windows show Studio inside the main workspace route
  return useLayout() === 'phone' ? <StudioScreen /> : <Redirect href="/" />;
}
