const axios = require('axios');

const AMAZON_TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
const ALEXA_LISTS_BASE = 'https://api.amazonalexa.com/v2/householdlists';

async function exchangeCodeForTokens(clientId, clientSecret, code, redirectUri) {
  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  });
  const response = await axios.post(AMAZON_TOKEN_URL, params.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 10000,
  });
  return response.data; // { access_token, refresh_token, expires_in, token_type }
}

async function refreshAccessToken(clientId, clientSecret, refreshToken) {
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
  const response = await axios.post(AMAZON_TOKEN_URL, params.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    timeout: 10000,
  });
  return response.data;
}

async function getHouseholdLists(accessToken) {
  const response = await axios.get(`${ALEXA_LISTS_BASE}/`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    timeout: 10000,
  });
  return response.data; // { lists: [...] }
}

async function getListItems(accessToken, alexaListId, status = 'active') {
  const response = await axios.get(`${ALEXA_LISTS_BASE}/${alexaListId}/${status}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    timeout: 10000,
  });
  return response.data; // { listId, name, state, version, items: [...] }
}

async function updateListItem(accessToken, alexaListId, itemId, value, status, version) {
  const response = await axios.put(
    `${ALEXA_LISTS_BASE}/${alexaListId}/items/${itemId}`,
    { value, status, version },
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      timeout: 10000,
    }
  );
  return response.data;
}

module.exports = {
  exchangeCodeForTokens,
  refreshAccessToken,
  getHouseholdLists,
  getListItems,
  updateListItem,
};
