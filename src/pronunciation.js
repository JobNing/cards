import { clips } from './speech-clips.js';

const player = new Audio();
let playback = 0;

export function stopPronunciation() {
  playback++;
  player.pause();
  window.speechSynthesis?.cancel();
}

export async function pronounce(text, notify) {
  stopPronunciation();
  const request = playback;
  if (clips[text]) {
    player.src = clips[text];
    try {
      await player.play();
      return;
    } catch {
      if (request !== playback) return;
    }
  }
  const synth = window.speechSynthesis;
  const voices = synth?.getVoices().filter(voice => /^en[-_]/i.test(voice.lang)) || [];
  const voice = voices.find(voice => /Samantha|Jenny|Aria|Karen|Moira|Serena|Zira/i.test(voice.name));
  if (!voice) return notify('此内容暂缺英语女声录音');
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  utterance.rate = 0.88;
  synth.speak(utterance);
}
