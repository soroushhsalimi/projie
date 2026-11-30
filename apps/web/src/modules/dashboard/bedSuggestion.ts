import type { DormBed, DormRoom } from '@/api/types'

export interface SuggestedBedOption {
  bed: DormBed
  room: DormRoom
  recommended: boolean
  freeRatio: number
}

export function rankAvailableBeds(
  rooms: DormRoom[],
  preferredBlockId?: string | null,
): SuggestedBedOption[] {
  const options: SuggestedBedOption[] = []

  for (const room of rooms) {
    if (room.out_of_service) continue
    const capacity = Math.max(1, room.capacity || room.beds.length)
    const freeRatio = room.available_count / capacity
    for (const bed of room.beds) {
      if (bed.status === 'available') {
        options.push({
          bed,
          room,
          recommended: false,
          freeRatio,
        })
      }
    }
  }

  options.sort((a, b) => {
    const aBlockMatch = preferredBlockId && a.room.block_id === preferredBlockId ? 1 : 0
    const bBlockMatch = preferredBlockId && b.room.block_id === preferredBlockId ? 1 : 0
    if (aBlockMatch !== bBlockMatch) return bBlockMatch - aBlockMatch

    // Prefer rooms with higher free ratio (less crowded / balanced load)
    if (Math.abs(b.freeRatio - a.freeRatio) > 0.001) {
      return b.freeRatio - a.freeRatio
    }

    // Prefer lower floor then natural room number
    if (a.room.floor !== b.room.floor) return a.room.floor - b.room.floor
    return a.room.room_number.localeCompare(b.room.room_number, 'en')
  })

  if (options[0]) {
    options[0].recommended = true
  }

  return options
}
