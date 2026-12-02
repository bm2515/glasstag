// Builds dist/chrome and dist/firefox (plus a zip of each) from extension/.
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const base = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
const icons = base.icons;
const only = {
  chrome: {
    permissions: [...base.permissions, 'sidePanel'],
    background: { service_worker: 'background.js' },
    side_panel: { default_path: 'sidepanel.html' },
  },
  firefox: {
    background: { scripts: ['background.js'] },
    sidebar_action: { default_title: 'Glasstag', default_panel: 'sidepanel.html', default_icon: icons, open_at_install: true },
    browser_specific_settings: { gecko: { id: 'glasstag-prototype@example.com', strict_min_version: '121.0', data_collection_permissions: { required: ['none'] } } },
  },
};
rmSync('dist', { recursive: true, force: true });
for (const [browser, extra] of Object.entries(only)) {
  const dir = `dist/${browser}`;
  cpSync('extension', dir, { recursive: true });
  writeFileSync(`${dir}/manifest.json`, JSON.stringify({ ...base, ...extra }, null, 2) + '\n');
  execFileSync('zip', ['-qr', `../glasstag-${browser}.zip`, '.'], { cwd: dir });
  console.log(`dist/${browser}  dist/glasstag-${browser}.zip`);
}
