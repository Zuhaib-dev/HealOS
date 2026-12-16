import { registerRootComponent } from "expo";
import { App } from "./src/App";

import * as SplashScreen from "expo-splash-screen";
SplashScreen.setOptions({ fade: true, duration: 220 });
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
registerRootComponent(App);
