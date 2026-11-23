/**
 * DHIS2 App Platform configuration (d2.config.js)
 * Compatible with DHIS2 App Shell (`d2-app-scripts start --proxy <url>`)
 * and DHIS2 App Management bundle packaging.
 */
const config = {
  type: 'app',
  name: 'hmis-reporting-capture-to-aggregate',
  title: 'HMIS Reporting (Capture to Aggregate)',
  description:
    'Load local plain-HTML HMIS dataset templates, verify current or past BS month capture data one field at a time, and submit verified aggregate JSON to target HMIS.',
  entryPoints: {
    app: './src/App.tsx',
  },
  minDHIS2Version: '2.38',
  pwa: {
    enabled: false,
  },
};

export default config;
