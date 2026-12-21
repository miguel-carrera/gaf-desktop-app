#!/usr/bin/env node
/**
 * Regenerate storage-registry/data-dictionary.md from data-dictionary.yaml.
 * See docs/brain-write-policy.md.
 */

const { renderDataDictionary } = require('./lib/render-data-dictionary.js');

function main() {
  try {
    const result = renderDataDictionary();
    console.log('Rendered data dictionary:', result.entityCount, 'entities');
    console.log('YAML:', result.yamlPath);
    console.log('MD:  ', result.mdPath);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { renderDataDictionary };
