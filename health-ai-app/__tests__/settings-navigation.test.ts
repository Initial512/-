import test from 'node:test';
import assert from 'node:assert/strict';
import { currentRoute, initialNav, navReducer, resolveBack } from '../src/app/navigation/stack.ts';

test('settings pushes from me once; child pages return to settings; settings pops back to me', () => {
  const me = initialNav({ name: 'me' });
  const settings = navReducer(me, { type: 'push', route: { name: 'settings' } });
  assert.deepEqual(settings.stack, [{ name: 'me' }, { name: 'settings' }]);
  assert.equal(navReducer(settings, { type: 'push', route: { name: 'settings' } }), settings);
  for (const name of ['aiKey', 'privacy', 'internal', 'generalSettings', 'syncSettings', 'about'] as const) {
    const child = navReducer(settings, { type: 'push', route: { name } });
    assert.deepEqual(currentRoute(navReducer(child, { type: 'pop' })), { name: 'settings' });
  }
  assert.equal(resolveBack(settings, false), 'pop');
  assert.deepEqual(navReducer(settings, { type: 'pop' }), me);
});
