'use strict';
/* global jest */

const { guardFetch } = require('./externalNetworkGuard.cjs');

jest.mock('expo/fetch', () => {
  const actual = jest.requireActual('expo/fetch');
  return { ...actual, fetch: guardFetch(actual.fetch) };
});
