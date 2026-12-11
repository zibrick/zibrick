// Where the project lives: links shown in the app (report a problem, source code).
export const REPO_URL = 'https://github.com/zibrick/zibrick';
export const ISSUES_URL = `${REPO_URL}/issues/new`;
// questions, ideas, "it works on my robot": GitHub Discussions of the organization
export const DISCUSSIONS_URL = 'https://github.com/orgs/zibrick/discussions';
// Bluefy: a third-party iOS browser with Web Bluetooth (Safari has none). Suggested on iPhone/iPad
// for Bluetooth LE models; not tested by us on a real device.
export const BLUEFY_URL = 'https://apps.apple.com/app/id1492822055';
// privacy policy on the site (Google Play wants it reachable from the app too); Russian has its own page
export const privacyUrl = (locale) => `https://zibrick.com/${locale === 'ru' ? 'ru/' : ''}privacy/`;
