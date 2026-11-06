/** package.json 是版本唯一来源；Expo 动态配置与 App 展示从同一份 JSON 读取。 */
import packageMetadata from '../../package.json' with { type: 'json' };

export const APP_VERSION = packageMetadata.version;
export const ANDROID_VERSION_CODE = packageMetadata.androidVersionCode;
