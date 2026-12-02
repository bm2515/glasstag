// One background script for both browsers: Chrome has a side panel, Firefox a sidebar.
const api = globalThis.browser || globalThis.chrome;
const openOnClick = () => api.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
if (api.sidePanel) openOnClick();
else api.action.onClicked.addListener(() => { api.sidebarAction.toggle(); });
api.runtime.onInstalled.addListener(() => {
  if (api.sidePanel) openOnClick();
  api.storage.local.get('settings').then(({ settings }) => {
    if (!settings) api.storage.local.set({ settings: { sharing: false } }); // research sharing starts off
  });
});
// Badge shows when Glasstag has read a product on the current tab.
api.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'listing' && sender.tab) {
    api.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#1240e0' });
    api.action.setBadgeText({ tabId: sender.tab.id, text: msg.ok ? '\u2713' : '' });
  }
});
