import type { PinnedAsset } from '../local-llm/catalog'

/** The Hugging Face repositories of the sherpa-onnx author hold each Piper voice in the sherpa-onnx layout. */
function huggingFace(repository: string, revision: string, name: string, size: number, sha256: string): PinnedAsset {
  return { url: `https://huggingface.co/${repository}/resolve/${revision}/${name}`, size, sha256 }
}

export interface CatalogVoice {
  id: string
  name: string
  language: string
  license: string
  model: PinnedAsset
  tokens: PinnedAsset
}

const PHONEME_REPOSITORY = 'csukuangfj/vits-piper-es_MX-claude-high'
const PHONEME_REVISION = '802b53b82c60d3de4f8b965314ac99bbec2499b0'

/**
 * The espeak-ng data that Spanish Piper voices need, by path inside `espeak-ng-data`.
 *
 * The full directory has 355 files for every language. Spanish needs the phoneme tables, the intonations,
 * the Spanish dictionary, and the `es` and `es-419` language files.
 */
export const phonemeData: Record<string, PinnedAsset> = {
  'phondata': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/phondata', 550424, '4e0288957874029a8c3c9f41a8f517ad4bf18127046decbdd4b9d1d6807ce3a3'),
  'phonindex': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/phonindex', 39074, '3ca7b8fa3b42624e4b0f152707e7a39245fce569aa99ea47c055d9e622fcf0c4'),
  'phontab': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/phontab', 55796, '886f3fa402cb0ba73d483aa8ad000af47a6b7cc06293c75a97913fba68a530f6'),
  'intonations': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/intonations', 2040, '3f8af65fd3eda9759a10f021d61361c120871f463515229c925995c7f90918cc'),
  'es_dict': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/es_dict', 49252, '3fa93e251eab80838a2d6207ee58c9c847270a65fe3fae98850e0185b5a2186c'),
  'lang/roa/es': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/lang/roa/es', 63, '966aa015ea5646d79f0ca4807cf5da7339aabd3782b55cfa5eb0d8c3fc8fc588'),
  'lang/roa/es-419': huggingFace(PHONEME_REPOSITORY, PHONEME_REVISION, 'espeak-ng-data/lang/roa/es-419', 167, 'ff0f84457ac40e3bcf61d6de58028312be74e0e6cbc3b742f31b3ce729c2aa0c'),
}

/** Spanish Piper voices. The Piper models have the MIT license. Each voice names the license of its recordings. */
export const catalogVoices: CatalogVoice[] = [
  {
    id: 'es-mx-claude',
    name: 'Claude (Mexico, high quality)',
    language: 'es-MX',
    license: 'Apache 2.0 (dataset)',
    model: huggingFace('csukuangfj/vits-piper-es_MX-claude-high', '802b53b82c60d3de4f8b965314ac99bbec2499b0', 'es_MX-claude-high.onnx', 63122441, 'f5eceb904655a60141037d957f21e6257efa93b8c8b7b818c0c57396217bcb1c'),
    tokens: huggingFace('csukuangfj/vits-piper-es_MX-claude-high', '802b53b82c60d3de4f8b965314ac99bbec2499b0', 'tokens.txt', 940, 'ef3a7e4a8d1af0c9d4dc45aaae1a6242ebe24a7ed6f3d025a49eb29682784c6d'),
  },
  {
    id: 'es-mx-ald',
    name: 'Ald (Mexico)',
    language: 'es-MX',
    license: 'Unlicense (dataset)',
    model: huggingFace('csukuangfj/vits-piper-es_MX-ald-medium', '7e97a71dada30e05c6bdb069f64c9e021401bfef', 'es_MX-ald-medium.onnx', 63201426, 'b5e77074846d97651421244167a11d53c762fa41f953de98ab21957a6036eab4'),
    tokens: huggingFace('csukuangfj/vits-piper-es_MX-ald-medium', '7e97a71dada30e05c6bdb069f64c9e021401bfef', 'tokens.txt', 921, '87c8ef66eae5473ed0cc0366b3964c736ca6c5f676c979522ea31234e47430b9'),
  },
  {
    id: 'es-ar-daniela',
    name: 'Daniela (Argentina, high quality)',
    language: 'es-AR',
    license: 'CC BY-SA 4.0 (dataset)',
    model: huggingFace('csukuangfj/vits-piper-es_AR-daniela-high', 'b95fc6d7ff65e5da79796531cb4e760931b89888', 'es_AR-daniela-high.onnx', 113851893, 'a9606e518795605fedc1d424154ddde1550eeee9df97786cb3efba3dabe971e7'),
    tokens: huggingFace('csukuangfj/vits-piper-es_AR-daniela-high', 'b95fc6d7ff65e5da79796531cb4e760931b89888', 'tokens.txt', 940, 'ef3a7e4a8d1af0c9d4dc45aaae1a6242ebe24a7ed6f3d025a49eb29682784c6d'),
  },
  {
    id: 'es-es-davefx',
    name: 'Davefx (Spain)',
    language: 'es-ES',
    license: 'CC0 (dataset)',
    model: huggingFace('csukuangfj/vits-piper-es_ES-davefx-medium', 'd5cddb304d484989611c1684db8878d4ef2fc506', 'es_ES-davefx-medium.onnx', 63201422, '329fc723ef304f8688df9ef819eea169a4181f60a77f53e087b19dbca07b09f8'),
    tokens: huggingFace('csukuangfj/vits-piper-es_ES-davefx-medium', 'd5cddb304d484989611c1684db8878d4ef2fc506', 'tokens.txt', 907, '2619c1a9de1bcf928162f40c583caf39368cfd6b2340c7bcad51dc634411ec36'),
  },
]
