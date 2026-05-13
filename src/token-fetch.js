export function getPartnerTab(tabs) {
  if (!Array.isArray(tabs)) {
    return null;
  }

  return tabs.find((tab) => typeof tab.url === 'string' && tab.url.startsWith('https://partner.yingdao.com/')) || null;
}

export function normalizeFetchedToken(value) {
  const token = typeof value === 'string' ? value.trim() : '';
  return token ? token : null;
}

export function extractAccessTokenResult(injectionResults) {
  if (!Array.isArray(injectionResults) || injectionResults.length === 0) {
    return null;
  }

  const result = injectionResults[0]?.result ?? null;
  if (typeof result === 'string') {
    return result;
  }

  if (result && typeof result === 'object') {
    return result.accessToken ?? result.ACCESS_TOKEN ?? null;
  }

  return null;
}

export function extractFetchedToken(injectionResults) {
  return normalizeFetchedToken(extractAccessTokenResult(injectionResults));
}
