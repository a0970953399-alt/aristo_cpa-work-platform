const fs = require('node:fs');
const path = require('node:path');
const cliLib = process.env.FIREBASE_TOOLS_LIB || path.join(process.env.APPDATA, 'npm/node_modules/firebase-tools/lib');
const { getAccessToken } = require(path.join(cliLib, 'auth.js'));
const permissionCases = require('./permission-rules.cjs');
const directory = require('./directory-rules.cjs');
const OPEN_USERS = /(match \/users\/\{userId\} \{[^}]*?)allow read: if true;/;
const CLOSED_USERS = '$1allow read: if isActiveUser();';

async function run(label, content, cases, accessToken) {
  const response = await fetch('https://firebaserules.googleapis.com/v1/projects/aristo-cpa-work-platform:test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: { files: [{ name: 'firestore.rules', content }] }, testSuite: { testCases: cases.map(item => ({ ...item.testCase, expressionReportLevel: 'FULL' })) } }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(JSON.stringify(result));
  console.log(`--- ${label}`);
  console.log('Issues:', JSON.stringify(result.issues || []));
  for (const [index, item] of (result.testResults || []).entries()) {
    console.log(`${item.state}: ${cases[index].name}`);
    if (item.state !== 'SUCCESS') {
      const visit = (report) => {
        if (report.values?.some(value => value.value === false)) console.log(JSON.stringify({ position: report.sourcePosition, values: report.values }));
        (report.children || []).forEach(visit);
      };
      (item.expressionReports || []).forEach(visit);
      console.log(JSON.stringify(item.debugMessages || []));
    }
  }
  if (result.testResults?.length !== cases.length || result.testResults.some(item => item.state !== 'SUCCESS')) process.exitCode = 1;
}

(async () => {
  const config = JSON.parse(fs.readFileSync(path.join(process.env.USERPROFILE, '.config/configstore/firebase-tools.json'), 'utf8'));
  const tokens = await getAccessToken(config.tokens.refresh_token, ['https://www.googleapis.com/auth/cloud-platform', 'https://www.googleapis.com/auth/firebase']);
  const content = fs.readFileSync(process.argv[2] || 'firestore.rules', 'utf8');
  const isOpen = OPEN_USERS.test(content);
  const closed = content.replace(OPEN_USERS, CLOSED_USERS);
  // While the transition line is open, check both the current rules and the version that will replace them.
  await Promise.all([
    ...(isOpen ? [run('current rules (transition)', content, [...permissionCases, ...directory.always, ...directory.transition], tokens.access_token)] : []),
    run('closed staff directory', closed, [...permissionCases, ...directory.always, ...directory.final], tokens.access_token),
  ]);
})().catch(error => { console.error(error.message); process.exitCode = 1; });

