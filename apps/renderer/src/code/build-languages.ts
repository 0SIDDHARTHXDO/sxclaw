import type * as Monaco from 'monaco-editor'

/** Build scripts have no upstream Monaco grammar in the bundled editor. */
export function registerBuildLanguages(monaco: typeof Monaco): void {
  monaco.languages.register({id:'cmake', extensions:['.cmake'], filenames:['CMakeLists.txt']})
  monaco.languages.setMonarchTokensProvider('cmake', {
    ignoreCase: true,
    tokenizer: {
      root: [
        [/#\[(=*)\[/, {token:'comment', next:'@blockComment.$1'}],
        [/#.*$/, 'comment'],
        [/\[(=*)\[/, {token:'string', next:'@bracketString.$1'}],
        [/"/, {token:'string', next:'@quoted'}],
        {include:'@variables'},
        [/\b(?:on|off|true|false|yes|no)\b/, 'constant'],
        [/\b\d+(?:\.\d+)*\b/, 'number'],
        [/[a-z_]\w*(?=\s*\()/, 'function'],
        [/[()]/, 'delimiter']
      ],
      variables: [[/\$(?:ENV|CACHE)?\{[^{}\n]+\}/, 'variable.predefined']],
      quoted: [
        [/\\./, 'string.escape'], {include:'@variables'},
        [/"/, {token:'string', next:'@pop'}], [/[^"\\$]+|./, 'string']
      ],
      blockComment: [[/\](=*)\]/, {cases:{'$1==$S2':{token:'comment',next:'@pop'},'@default':'comment'}}], [/[^\]]+|./,'comment']],
      bracketString: [[/\](=*)\]/, {cases:{'$1==$S2':{token:'string',next:'@pop'},'@default':'string'}}], [/[^\]]+|./,'string']]
    }
  })
  monaco.languages.setLanguageConfiguration('cmake',{comments:{lineComment:'#'},brackets:[['(',')']]})

  monaco.languages.register({id:'makefile', extensions:['.mk'], filenames:['Makefile','makefile','GNUmakefile']})
  monaco.languages.setMonarchTokensProvider('makefile', {
    tokenizer: {
      root: [
        [/^\t+[@+\-]?[a-zA-Z_][\w.-]*/, 'function'],
        [/#.*$/, 'comment'],
        [/^\s*(?:-?include|sinclude|ifeq|ifneq|ifdef|ifndef|else|endif|define|endef|export|unexport|override|private|vpath)\b/, 'keyword'],
        [/^[^\s#:=]+(?=\s*:{1,2}(?!=))/, 'type'],
        [/[\w.-]+(?=\s*(?:[?:+!]?=|::=))/, 'attribute.name'],
        [/[?:+!]?=|::?|\|/, 'operator'],
        {include:'@arguments'}
      ],
      arguments: [
        [/\$(?:\([^()]*\)|\{[^{}]*\}|[@<^?%+*|$])/, 'variable.predefined'],
        [/"(?:[^"\\]|\\.)*"|'[^']*'/, 'string'],
        [/\b\d+\b/, 'number']
      ]
    }
  })
  monaco.languages.setLanguageConfiguration('makefile',{comments:{lineComment:'#'}})
}
