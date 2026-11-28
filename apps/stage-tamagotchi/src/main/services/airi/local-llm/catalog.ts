import type { LocalLlmBackend } from '../../../../shared/local-llm'

import gemma3ToolsTemplate from './chat-templates/gemma-3-tools.jinja?raw'

/** One file with a fixed URL, size, and SHA-256. A download that does not match is discarded. */
export interface PinnedAsset {
  url: string
  size: number
  sha256: string
}

/** The file name at the end of the asset URL. */
export function assetFileName(asset: PinnedAsset): string {
  return new URL(asset.url).pathname.split('/').at(-1)!
}

export interface EngineBuild {
  backend: LocalLlmBackend
  /** All archives extract into one directory. CUDA builds need a second archive with the runtime libraries. */
  archives: PinnedAsset[]
}

export interface CatalogModel {
  id: string
  name: string
  description: string
  license: string
  ramGiB: number
  vramGiB: number
  /** A split GGUF lists its parts in order. llama-server loads the first part and finds the others. */
  files: PinnedAsset[]
  /** The multimodal projector. A model with a projector reads images. */
  projector?: PinnedAsset
  /** A Jinja chat template that replaces the template in the GGUF, for example to add tools. */
  chatTemplate?: ChatTemplate
}

export interface ChatTemplate {
  /** The file name in the templates directory. The manager writes the source there before each start. */
  name: string
  source: string
}

/** The llama.cpp release of every engine below. Change it together with all engine pins. */
export const LLAMA_CPP_TAG = 'b12644'

function release(name: string, size: number, sha256: string): PinnedAsset {
  return { url: `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_CPP_TAG}/${name}`, size, sha256 }
}

/** Engine builds by `<platform>-<arch>`. The first build of each list is the default. */
export const engineBuilds: Record<string, EngineBuild[]> = {
  'win32-x64': [
    {
      backend: 'cuda',
      archives: [
        release(`llama-${LLAMA_CPP_TAG}-bin-win-cuda-12.4-x64.zip`, 358032118, 'b72264d4a3222828ce9c6a818e38766797948f8503742b217937bfc823929a5d'),
        release(`cudart-llama-bin-win-cuda-12.4-x64.zip`, 391443627, '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6'),
      ],
    },
    { backend: 'vulkan', archives: [release(`llama-${LLAMA_CPP_TAG}-bin-win-vulkan-x64.zip`, 38939678, '8ff3afebf1ee0d030c3f30450868f9177d0caf053b1aadcab1780067527c6f22')] },
    { backend: 'cpu', archives: [release(`llama-${LLAMA_CPP_TAG}-bin-win-cpu-x64.zip`, 25097513, '245c62729788171ee29259cc7c6a69ed2af79701dc537983d677c841d9076029')] },
  ],
  'linux-x64': [
    { backend: 'vulkan', archives: [release(`llama-${LLAMA_CPP_TAG}-bin-ubuntu-vulkan-x64.tar.gz`, 36979076, 'f30272be11e6c9c2d5598cd37f6f6019ae5e68b0e7f746b69e6570c2ffda8c7a')] },
    { backend: 'cpu', archives: [release(`llama-${LLAMA_CPP_TAG}-bin-ubuntu-x64.tar.gz`, 23299158, '7cff30bdd348bd2cf1b999e9323c97491d77dab4f5ce129629f590d75f9e6756')] },
  ],
  'darwin-arm64': [
    { backend: 'metal', archives: [release(`llama-${LLAMA_CPP_TAG}-bin-macos-arm64.tar.gz`, 16643823, 'a8eaa6748e88b93c529d5faa6de53125c46a48858c6ed85a1a7e576922568408')] },
  ],
}

function huggingFace(repository: string, revision: string, name: string, size: number, sha256: string): PinnedAsset {
  return { url: `https://huggingface.co/${repository}/resolve/${revision}/${name}`, size, sha256 }
}

const GEMMA3_4B_REVISION = 'd0976223747697cb51e056d85c532013931fe52e'

/** Pinned revisions of the Qwen2.5 Instruct GGUF repositories, by parameter count in billions. */
const QWEN25_REVISIONS = {
  1.5: '91cad51170dc346986eccefdc2dd33a9da36ead9',
  3: '7dabda4d13d513e3e842b20f0d435c732f172cbe',
  7: 'bb5d59e06d9551d752d08b292a50eb208b07ab1f',
} as const

function qwen25(version: keyof typeof QWEN25_REVISIONS, part: string, size: number, sha256: string): PinnedAsset {
  return huggingFace(`Qwen/Qwen2.5-${version}B-Instruct-GGUF`, QWEN25_REVISIONS[version], `qwen2.5-${version}b-instruct-q4_k_m${part}.gguf`, size, sha256)
}

/** Downloadable models. The memory values are conservative and include room for the engine and the context. */
export const catalogModels: CatalogModel[] = [
  {
    id: 'gemma-3-4b',
    name: 'Gemma 3 4B',
    description: 'Google model that also reads images, for example screenshots. Good Spanish. Its tools come from a chat template of this app, so it calls tools less reliably than Qwen3 VL. It fits on a 6 GB GPU.',
    license: 'Gemma Terms of Use',
    ramGiB: 12,
    vramGiB: 6,
    files: [huggingFace('ggml-org/gemma-3-4b-it-GGUF', GEMMA3_4B_REVISION, 'gemma-3-4b-it-Q4_K_M.gguf', 2489757856, '882e8d2db44dc554fb0ea5077cb7e4bc49e7342a1f0da57901c0802ea21a0863')],
    projector: huggingFace('ggml-org/gemma-3-4b-it-GGUF', GEMMA3_4B_REVISION, 'mmproj-model-f16.gguf', 851251104, '8c0fb064b019a6972856aaae2c7e4792858af3ca4561be2dbf649123ba6c40cb'),
    chatTemplate: { name: 'gemma-3-tools.jinja', source: gemma3ToolsTemplate },
  },
  {
    id: 'qwen3-vl-4b',
    name: 'Qwen3 VL 4B',
    description: 'General model that also reads images, for example screenshots for computer use. Good Spanish and tool calls. It fits on a 6 GB GPU.',
    license: 'Apache 2.0',
    ramGiB: 12,
    vramGiB: 6,
    files: [huggingFace('Qwen/Qwen3-VL-4B-Instruct-GGUF', '1cd86afb9a95c410a6038ab3b40d8b578c892266', 'Qwen3VL-4B-Instruct-Q4_K_M.gguf', 2497281664, '66358cb18bb6b3b1b6675aa412c7a88ef01d228f481184d13668e5201c730a0a')],
    projector: huggingFace('Qwen/Qwen3-VL-4B-Instruct-GGUF', '1cd86afb9a95c410a6038ab3b40d8b578c892266', 'mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf', 453974304, '30ba2c7dd3127a4561b6cba9d13d0f711c91bdb38742e2f56d73c8cb596bd06d'),
  },
  {
    id: 'qwen3-4b',
    name: 'Qwen3 4B',
    description: 'Fast general model with good Spanish. It fits on a 6 GB GPU.',
    license: 'Apache 2.0',
    ramGiB: 12,
    vramGiB: 6,
    files: [huggingFace('Qwen/Qwen3-4B-GGUF', 'a9a60d009fa7ff9606305047c2bf77ac25dbec49', 'Qwen3-4B-Q4_K_M.gguf', 2497280256, '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5')],
  },
  {
    id: 'pantheon-proto-rp-1.8-30b-a3b',
    name: 'Pantheon Proto RP 1.8 30B A3B',
    description: 'Roleplay model on Qwen3 30B A3B. Only 3B parameters are active, so it runs split between GPU and RAM. Trained in English.',
    license: 'Apache 2.0',
    ramGiB: 24,
    vramGiB: 6,
    files: [huggingFace('bartowski/Gryphe_Pantheon-Proto-RP-1.8-30B-A3B-GGUF', 'bce24e9f1fa6b44b89d02f610e1bca55fb77f3d3', 'Gryphe_Pantheon-Proto-RP-1.8-30B-A3B-Q4_K_M.gguf', 18632180192, 'b72fe703a992fba9595c24b96737a2b5199da89a1a3870b8bd57746dc3c123ae')],
  },
  {
    id: 'pantheon-rp-1.5-12b-nemo',
    name: 'Pantheon RP 1.5 12B Nemo',
    description: 'Roleplay model on Mistral Nemo 12B. Trained in English.',
    license: 'Apache 2.0',
    ramGiB: 24,
    vramGiB: 12,
    files: [huggingFace('bartowski/Pantheon-RP-1.5-12b-Nemo-GGUF', '59074bf2a9562fb2cb83aef87a699e6e9d96c3cb', 'Pantheon-RP-1.5-12b-Nemo-Q4_K_M.gguf', 7477204544, '52189ac07760a7de32b91582edf73d35de42cf884992196f3dca5a11866b9ecb')],
  },
  {
    id: 'qwen2.5-1.5b',
    name: 'Qwen2.5 1.5B',
    description: 'Very small model for old computers.',
    license: 'Apache 2.0',
    ramGiB: 6,
    vramGiB: 2,
    files: [qwen25(1.5, '', 1117320736, '6a1a2eb6d15622bf3c96857206351ba97e1af16c30d7a74ee38970e434e9407e')],
  },
  {
    id: 'qwen2.5-3b',
    name: 'Qwen2.5 3B',
    description: 'Small model with a research-only license.',
    license: 'Qwen Research',
    ramGiB: 8,
    vramGiB: 4,
    files: [qwen25(3, '', 2104932768, '626b4a6678b86442240e33df819e00132d3ba7dddfe1cdc4fbb18e0a9615c62d')],
  },
  {
    id: 'qwen2.5-7b',
    name: 'Qwen2.5 7B',
    description: 'Larger general model in two files.',
    license: 'Apache 2.0',
    ramGiB: 16,
    vramGiB: 8,
    files: [
      qwen25(7, '-00001-of-00002', 3993201344, 'dfce12e3862a5283ccfb88221b48480e58745165de856439950d0f22590580db'),
      qwen25(7, '-00002-of-00002', 689872288, '539cf93f78e887edea1c04e2d7d8cdaca9d01dae9c9025bcb8accbe29df3d72a'),
    ],
  },
]
