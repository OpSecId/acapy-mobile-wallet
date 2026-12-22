/** Writes schema.graphql, which the web app's code generation reads. */
import {lexicographicSortSchema, printSchema} from 'graphql';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {schema} from '../src/schema';

const out = fileURLToPath(new URL('../schema.graphql', import.meta.url));
writeFileSync(out, printSchema(lexicographicSortSchema(schema)) + '\n');
console.log(`Wrote ${out}`);
