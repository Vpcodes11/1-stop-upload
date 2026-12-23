import * as meta from './meta.js';
import * as threads from './threads.js';
import * as youtube from './youtube.js';
import * as snapchat from './snapchat.js';
import { config } from '../config.js';

// provider = OAuth flow ('facebook' connects both FB Pages and their linked Instagram accounts)
export const providers = {
  facebook: { authUrl: meta.authUrl, handleCallback: meta.handleCallback, configured: () => !!(config.meta.appId && config.meta.appSecret) },
  threads:  { authUrl: threads.authUrl, handleCallback: threads.handleCallback, configured: () => !!(config.threads.appId && config.threads.appSecret) },
  youtube:  { authUrl: youtube.authUrl, handleCallback: youtube.handleCallback, configured: () => !!(config.google.clientId && config.google.clientSecret) },
  snapchat: { authUrl: snapchat.authUrl, handleCallback: snapchat.handleCallback, configured: () => !!(config.snap.clientId && config.snap.clientSecret) },
};

export const publishers = {
  facebook: meta.publishFacebook,
  instagram: meta.publishInstagram,
  threads: threads.publish,
  youtube: youtube.publish,
  snapchat: snapchat.publish,
};
