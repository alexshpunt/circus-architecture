// The files of a repository, as they are on the disk or as they were in a commit.
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const MANY = 1 << 28;
const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], {encoding: 'utf8', maxBuffer: MANY, stdio: ['ignore', 'pipe', 'ignore']}).trim();
const linesOf = text => text ? text.split('\n') : [];

/** Another agent can delete a file between the list and the reading. */
const isFile = path => statSync(path, {throwIfNoEntry: false})?.isFile() ?? false;

function commitOf(root, ref) {
  const [hash, short, date, subject] = git(root, 'log', '-1', '--format=%H%n%h%n%cI%n%s', ref).split('\n');
  return {hash, short, date, subject};
}

/** How many commits of the main branch on the server this commit does not have. It uses the last fetch. */
function behindOf(root, ref) {
  try {
    return Number(git(root, 'rev-list', '--count', ref + '..origin/HEAD'));
  } catch {
    return 0;
  }
}

/**
 * Opens a repository. id: the start of the IDs of its files. ref: a commit; without it the files on the disk with all
 * edits. Returns {id, root, commit, behind, edited, files, has(path), read(path), close()}, with paths from the root.
 */
export function openRepository(id, folder, ref) {
  const source = resolve(folder), names = new Map();
  const listed = ref ? git(source, 'ls-tree', '-r', '--name-only', ref) : git(source, 'ls-files', '-co', '--exclude-standard');
  let root = source, close = () => {};
  if (ref) {
    root = mkdtempSync(join(tmpdir(), 'circus-architecture-'));
    close = () => rmSync(root, {recursive: true, force: true});
    const archive = execFileSync('git', ['-C', source, 'archive', ref], {maxBuffer: MANY});
    execFileSync('tar', ['-x', '-C', root], {input: archive});
  }
  const files = linesOf(listed).filter(path => isFile(join(root, path))).sort();
  const known = new Set(files);
  return {
    id, root, files, close,
    commit: commitOf(source, ref ?? 'HEAD'),
    behind: behindOf(source, ref ?? 'HEAD'),
    edited: ref ? 0 : linesOf(git(source, 'status', '--porcelain')).length,
    has: path => known.has(path),
    read(path) {
      if (!names.has(path)) names.set(path, readFileSync(join(root, path), 'utf8'));
      return names.get(path);
    }
  };
}

/** A text that changes with each commit and each edit of the files. */
export function stateOf(folder, ref) {
  const source = resolve(folder), hash = git(source, 'rev-parse', ref ?? 'HEAD');
  if (ref) return hash;
  const edited = linesOf(git(source, 'status', '--porcelain', '-uall')).map(line => line + ' ' + (statSync(join(source, line.slice(line.indexOf(' ', 1) + 1).trim()), {throwIfNoEntry: false})?.mtimeMs ?? ''));
  return [hash, ...edited].join('\n');
}
