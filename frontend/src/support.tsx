import { createContext, useContext } from 'react'
import type { Contact } from './api'

/** Kontak toko dari dashboard admin. Null berarti belum diisi. */
export const Support=createContext<Contact|null>(null)
export const useSupport=()=>useContext(Support)
