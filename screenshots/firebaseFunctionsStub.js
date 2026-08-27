/**
 * firebase/functions, with nothing behind it.
 *
 * The verification screen asks a Cloud Function for a code. Neither the
 * screenshot harness nor the browser check has one — and neither should call
 * out to the real project — so every callable answers the way an undeployed
 * function does. utils/auth/verificationCode.js treats that as "no code service
 * here" and falls back to the link flow, which is exactly the path worth
 * photographing anyway: it is what a signed-up player sees today.
 */
export const getFunctions = () => ({});
export const httpsCallable = () => () =>
  Promise.reject(Object.assign(new Error('no functions here'), { code: 'functions/not-found' }));
export const connectFunctionsEmulator = () => {};
