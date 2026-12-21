#!/usr/bin/env node
/**
 * Publish a library from its dev folder to a versioned folder in shared.
 *
 * Definitions:
 * - Published = folder named <lib-name>_v<n.n.n> (e.g. log-writer_v1.0.0).
 * - Development = folder named only <lib-name> (no version). This is the folder we publish from.
 * - Multiple versions of the same library can exist; each publish creates a new _v<n.n.n> folder.
 *
 * Flow: copy from shared/<category>/<lib-name> (dev) to shared/<category>/<lib-name>_v<new-version>.
 * New version is computed by bumping (major | minor | patch) from the latest existing published version.
 */

const path = require('path');
const fs = require('fs');
const readline = require('readline');
const { AUTOMATIONS_LIBRARY_PATH, AUTOMATIONS_LIBRARY } = require('./config.js');

const { SHARED_DIR } = AUTOMATIONS_LIBRARY;

const VERSIONED_FOLDER_REGEX = /^(.+)_v(\d+)\.(\d+)\.(\d+)$/;

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      copyRecursive(path.join(src, name), path.join(dest, name));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

function parseVersion(folderName) {
  const m = folderName.match(VERSIONED_FOLDER_REGEX);
  if (!m) return null;
  const [, name, major, minor, patch] = m;
  return { name, major: parseInt(major, 10), minor: parseInt(minor, 10), patch: parseInt(patch, 10), folder: folderName };
}

function getLatestPublishedVersion(categoryDir, libName) {
  if (!fs.existsSync(categoryDir)) return null;
  const entries = fs.readdirSync(categoryDir, { withFileTypes: true });
  const versions = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const v = parseVersion(e.name);
    if (v && v.name === libName) versions.push(v);
  }
  if (versions.length === 0) return null;
  versions.sort((a, b) => {
    if (a.major !== b.major) return b.major - a.major;
    if (a.minor !== b.minor) return b.minor - a.minor;
    return b.patch - a.patch;
  });
  return versions[0];
}

function bumpVersion(latest, bumpType) {
  const major = latest ? latest.major : 0;
  const minor = latest ? latest.minor : 0;
  const patch = latest ? latest.patch : 0;
  switch (bumpType) {
    case 'major':
      return { major: major + 1, minor: 0, patch: 0 };
    case 'minor':
      return { major, minor: minor + 1, patch: 0 };
    case 'patch':
      return { major, minor, patch: patch + 1 };
    default:
      throw new Error('Bump type must be major, minor, or patch');
  }
}

function askBumpType() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question('Bump version: major, minor or patch? ', (answer) => {
      rl.close();
      const t = (answer || '').trim().toLowerCase();
      if (['major', 'minor', 'patch'].includes(t)) resolve(t);
      else resolve('patch');
    });
  });
}

function main() {
  const category = process.argv[2];   // e.g. "clients"
  const libName = process.argv[3];   // e.g. "log-writer" (dev folder name)
  const bumpArg = process.argv[4];   // optional: major | minor | patch

  if (!category || !libName) {
    console.error('Usage: node publish-library.js <category> <library_name> [major|minor|patch]');
    console.error('');
    console.error('Publishes the dev library (folder without version) to a versioned folder <library_name>_v<n.n.n>.');
    console.error('Dev folder must exist at: shared/<category>/<library_name>');
    console.error('If bump is omitted, you will be prompted (major | minor | patch).');
    console.error('');
    console.error('Example: node publish-library.js clients log-writer patch');
    console.error('Example: node publish-library.js clients google-drive');
    process.exit(1);
  }

  const sharedRoot = path.join(AUTOMATIONS_LIBRARY_PATH, SHARED_DIR);
  const categoryDir = path.join(sharedRoot, category);
  const devDir = path.join(categoryDir, libName);

  if (!fs.existsSync(AUTOMATIONS_LIBRARY_PATH)) {
    console.error('Automations library not found:', AUTOMATIONS_LIBRARY_PATH);
    process.exit(1);
  }
  if (!fs.existsSync(devDir)) {
    console.error('Dev library folder not found:', devDir);
    console.error('A library in development must exist at shared/<category>/<library_name> (no version in the name).');
    process.exit(1);
  }

  const latest = getLatestPublishedVersion(categoryDir, libName);
  if (latest) {
    console.log('Latest published version:', `${libName}_v${latest.major}.${latest.minor}.${latest.patch}`);
  } else {
    console.log('No published version yet; next version will be 1.0.0 (major from 0.0.0).');
  }

  const run = async () => {
    let bumpType = (bumpArg || '').trim().toLowerCase();
    if (!['major', 'minor', 'patch'].includes(bumpType)) {
      bumpType = await askBumpType();
    }

    const next = bumpVersion(latest, bumpType);
    const versionStr = `${next.major}.${next.minor}.${next.patch}`;
    const publishedFolderName = `${libName}_v${versionStr}`;
    const destDir = path.join(categoryDir, publishedFolderName);

    if (fs.existsSync(destDir)) {
      console.error('Destination already exists:', destDir);
      process.exit(1);
    }

    console.log('Publishing', libName, '->', publishedFolderName, '...');
    copyRecursive(devDir, destDir);
    console.log('Done. Published to:', destDir);
  };

  run().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}

main();
