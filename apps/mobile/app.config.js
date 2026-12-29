/**
 * app.json에 빌드할 때만 아는 값을 더한다.
 * 지도 키(GOOGLE_MAPS_ANDROID_KEY)는 GitHub Secrets에서 빌드 때만 들어온다. 값을 여기나 다른 파일에 적지 않는다.
 */
module.exports = ({ config }) => {
  const key = process.env.GOOGLE_MAPS_ANDROID_KEY;
  if (!key) return config;
  return { ...config, android: { ...config.android, config: { ...config.android?.config, googleMaps: { apiKey: key } } } };
};
