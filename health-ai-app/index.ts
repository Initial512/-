import { registerRootComponent } from 'expo';

import App from './App';

// registerRootComponent 同时适配 Expo Go 与 development build
registerRootComponent(App);
