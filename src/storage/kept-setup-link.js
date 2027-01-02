import { cleanSetupLink } from '../lib/setup-link.js';

const SETUP_LINK = 'setup-link';

export function createKeptSetupLink({ values }) {
  function choose({ given, query }) {
    const isBackFromSignIn = query.has('state') && (query.has('code') || query.has('error'));
    const link = cleanSetupLink(isBackFromSignIn ? values.readJson(SETUP_LINK) : given);
    if (link) values.write(SETUP_LINK, link);
    else values.remove(SETUP_LINK);
    return link;
  }

  return { choose, forget: () => values.remove(SETUP_LINK) };
}
