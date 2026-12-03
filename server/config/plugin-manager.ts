import {
  defineAppConfig,
  envString,
  type AppConfigFactory,
} from '@nocobase/app-server/config';

export interface PluginManagerConfig {
  readonly registry: string;
  readonly downloadRegistry: string;
  readonly token?: string;
}

const pluginManager: AppConfigFactory<PluginManagerConfig> = defineAppConfig({
  defaults: {
    registry: 'https://nexus.lifewit.cn/repository/lnp_nocobase_plugin/',
    downloadRegistry: 'https://nexus.lifewit.cn/repository/lnp-plugin/',
  },
  env: {
    LNP_PLUGIN_REGISTRY: envString('registry'),
    LNP_PLUGIN_DOWNLOAD_REGISTRY: envString('downloadRegistry'),
    LNP_PLUGIN_NPM_TOKEN: envString('token', { secret: true }),
  },
});

export default pluginManager;
