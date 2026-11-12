import type { SifrApi } from '../../shared/api'

declare global {
  interface Window {
    sifr: SifrApi
  }
}

export {}
