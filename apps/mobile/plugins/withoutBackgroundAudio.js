/**
 * expo-audio가 넣는 백그라운드 재생·녹음 서비스를 출시 앱에서 뺀다.
 * 앱은 화면이 켜져 있을 때만 소리를 내고 잠금 화면 재생(setActiveForLockScreen)과 녹음을 쓰지 않는다.
 * 권한은 app.json의 android.blockedPermissions로 뺀다. 백그라운드 재생을 넣게 되면 둘 다 되돌린다.
 */
const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const SERVICES = ['expo.modules.audio.service.AudioControlsService', 'expo.modules.audio.service.AudioRecordingService'];

module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    c.modResults.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.service = (app.service ?? []).filter((s) => !SERVICES.includes(s.$['android:name']));
    for (const name of SERVICES) app.service.push({ $: { 'android:name': name, 'tools:node': 'remove' } });
    return c;
  });
