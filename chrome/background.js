// Clicking the toolbar icon opens the Glasstag side panel.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.storage.local.get('settings').then(({ settings }) => {
    if (!settings) chrome.storage.local.set({ settings: { sharing: false } }); // research sharing starts off
  });
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Badge shows when Glasstag has read a product on the current tab.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === 'listing' && sender.tab) {
    chrome.action.setBadgeBackgroundColor({ tabId: sender.tab.id, color: '#1240e0' });
    chrome.action.setBadgeText({ tabId: sender.tab.id, text: msg.ok ? '✓' : '' });
  }
});
