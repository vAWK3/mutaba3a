import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTfvarsBooleans, productionFlags, type ProductionFlags } from './prod-flags.js';

export const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TERRAFORM_DIR = join(SERVER_DIR, 'infrastructure', 'terraform');

export interface TerraformInputs {
  variablesTf: string;
  tfSources: string[];
  tfvarsBooleans: Record<string, boolean>;
  /** Which tfvars file the values came from (a path, never its contents). */
  tfvarsSource: string;
}

/**
 * production.tfvars is git-ignored: it is in the main checkout, not in a worktree. Order: PROD_TFVARS, this checkout's
 * terraform directory, the main checkout's (found through git's common directory), then production.tfvars.example.
 */
export function findProductionTfvars(terraformDir = TERRAFORM_DIR, env: NodeJS.ProcessEnv = process.env): string {
  const candidates: string[] = [];
  if (env.PROD_TFVARS) candidates.push(env.PROD_TFVARS);
  candidates.push(join(terraformDir, 'production.tfvars'));
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: terraformDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    candidates.push(join(dirname(common), 'server', 'infrastructure', 'terraform', 'production.tfvars'));
  } catch {
    // not a git checkout (a copied tree): the example below
  }
  return candidates.find((path) => existsSync(path)) ?? join(terraformDir, 'production.tfvars.example');
}

export function readTerraformInputs(terraformDir = TERRAFORM_DIR, tfvarsPath = findProductionTfvars(terraformDir)): TerraformInputs {
  const tfFiles = readdirSync(terraformDir).filter((name) => name.endsWith('.tf'));
  return {
    variablesTf: readFileSync(join(terraformDir, 'variables.tf'), 'utf8'),
    tfSources: tfFiles.map((name) => readFileSync(join(terraformDir, name), 'utf8')),
    tfvarsBooleans: parseTfvarsBooleans(readFileSync(tfvarsPath, 'utf8')),
    tfvarsSource: tfvarsPath,
  };
}

export function readProductionFlags(terraformDir = TERRAFORM_DIR, tfvarsPath?: string): { production: ProductionFlags; source: string } {
  const inputs = readTerraformInputs(terraformDir, tfvarsPath);
  return { production: productionFlags(inputs), source: inputs.tfvarsSource.endsWith('.example') ? 'production.tfvars.example (production.tfvars not found)' : 'production.tfvars' };
}
