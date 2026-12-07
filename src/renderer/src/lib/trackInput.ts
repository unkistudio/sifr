import type { DragEvent } from 'react'
import type { PickedFile } from '../../../shared/api'
import type { AudioFileInput } from '../store'
import { readPickedFile } from './files'

const AUDIO_PATTERN = /\.(mp3|wav|flac|m4a|aac|ogg|oga|opus|aif|aiff)$/i

export function audioInputsFromPicked(files: PickedFile[]): AudioFileInput[] {
  return files.map((file) => ({
    name: file.name,
    size: file.size,
    read: () => readPickedFile(file.path)
  }))
}

export function audioInputsFromFiles(files: File[]): AudioFileInput[] {
  return files
    .filter((file) => file.type.startsWith('audio/') || AUDIO_PATTERN.test(file.name))
    .map((file) => ({
      name: file.name,
      size: file.size,
      read: () => file.arrayBuffer()
    }))
}

export function audioInputsFromDrop(event: DragEvent): AudioFileInput[] {
  return audioInputsFromFiles(Array.from(event.dataTransfer.files))
}
