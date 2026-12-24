const ANALYSER_FFT_SIZE = 1024;

export function createLevelAnalyser(context) {
  const analyser = context.createAnalyser();
  analyser.fftSize = ANALYSER_FFT_SIZE;
  return analyser;
}
