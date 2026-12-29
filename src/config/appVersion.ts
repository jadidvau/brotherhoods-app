import pkg from '../../package.json';

const injectedVersion =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '';
const injectedCode =
  typeof __APP_VERSION_CODE__ !== 'undefined' && Number.isFinite(Number(__APP_VERSION_CODE__))
    ? Number(__APP_VERSION_CODE__)
    : NaN;

const pkgVersionCode = Number((pkg as { versionCode?: number }).versionCode);

export const APP_VERSION_NAME: string = injectedVersion || pkg.version;
export const APP_VERSION: string = APP_VERSION_NAME;
export const APP_VERSION_CODE: number =
  Number.isFinite(injectedCode) && injectedCode > 0
    ? injectedCode
    : Number.isFinite(pkgVersionCode) && pkgVersionCode > 0
      ? pkgVersionCode
      : 1;
export const RELEASE_CHANNEL = 'stable';
export const OFFICIAL_GROUP_ID = 'brotherhoods-official';
export const DEFAULT_BRAND_NAME = "Brotherhood'S";
export const DEFAULT_LOGO_URL = `${import.meta.env.BASE_URL}src/assets/images/brotherhoods_emblem_1798442556834.jpg`;
