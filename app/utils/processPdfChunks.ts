export class PdfChunkProcessingError<T> extends Error {
  constructor(
    public readonly sectionIndex: number,
    public readonly totalSections: number,
    public readonly completedResults: T[],
  ) {
    super(`Section ${sectionIndex + 1} of ${totalSections} failed.`);
  }
}

type Options<T> = {
  completedResults?: T[];
  onProgress?: (sectionIndex: number, totalSections: number) => void;
  onResult?: (results: T[]) => void;
};

export async function processPdfChunksSequentially<TChunk, TResult>(
  chunks: TChunk[],
  generate: (chunk: TChunk, sectionIndex: number) => Promise<TResult>,
  options: Options<TResult> = {},
) {
  const results = [...(options.completedResults || [])];
  for (let index = results.length; index < chunks.length; index += 1) {
    options.onProgress?.(index, chunks.length);
    try {
      results.push(await generate(chunks[index], index));
      options.onResult?.([...results]);
    } catch {
      throw new PdfChunkProcessingError(index, chunks.length, results);
    }
  }
  return results;
}
