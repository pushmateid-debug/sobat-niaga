import { pwaInstall } from './pwaInstall';

test('captures the browser prompt and uses it only once', async () => {
  pwaInstall.initialize();
  const event = new Event('beforeinstallprompt', { cancelable: true });
  event.prompt = jest.fn().mockResolvedValue(undefined);
  event.userChoice = Promise.resolve({ outcome: 'dismissed' });
  window.dispatchEvent(event);

  expect(event.defaultPrevented).toBe(true);
  expect(pwaInstall.getDeferredPrompt()).toBe(event);
  await expect(pwaInstall.triggerInstall()).resolves.toEqual({ outcome: 'dismissed' });
  await expect(pwaInstall.triggerInstall()).resolves.toBeNull();
  expect(event.prompt).toHaveBeenCalledTimes(1);
});

test('clears the pending prompt after installation', () => {
  const event = new Event('beforeinstallprompt', { cancelable: true });
  window.dispatchEvent(event);
  window.dispatchEvent(new Event('appinstalled'));
  expect(pwaInstall.getDeferredPrompt()).toBeNull();
  expect(pwaInstall.getIsAppInstalled()).toBe(true);
});
