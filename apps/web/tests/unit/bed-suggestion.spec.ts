import { describe, expect, it } from 'vitest'

import type { DormRoom } from '@/api/types'
import { rankAvailableBeds } from '@/modules/dashboard/bedSuggestion'

function makeRoom(partial: Partial<DormRoom> & { id: string; block_id: string; room_number: string }): DormRoom {
  return {
    block_name: 'بلوک نمونه',
    block_code: 'BLK',
    floor: 1,
    monthly_fee_toman: 4000000,
    notes: '',
    out_of_service: false,
    capacity: 2,
    occupied_count: 0,
    reserved_count: 0,
    available_count: 2,
    beds: [],
    ...partial,
  }
}

describe('rankAvailableBeds smart suggestion', () => {
  it('prioritizes preferred block, excludes out_of_service rooms, and picks least occupied room', () => {
    const rooms: DormRoom[] = [
      makeRoom({
        id: 'r-other',
        block_id: 'block-b',
        room_number: '101',
        available_count: 2,
        capacity: 2,
        beds: [
          { id: 'b-other-1', room_id: 'r-other', label: 'تخت ۱', status: 'available', occupant_user_id: null, occupant_name: null, request_id: null },
        ],
      }),
      makeRoom({
        id: 'r-oos',
        block_id: 'block-a',
        room_number: '102',
        out_of_service: true,
        available_count: 2,
        capacity: 2,
        beds: [
          { id: 'b-oos-1', room_id: 'r-oos', label: 'تخت ۱', status: 'available', occupant_user_id: null, occupant_name: null, request_id: null },
        ],
      }),
      makeRoom({
        id: 'r-busy',
        block_id: 'block-a',
        room_number: '103',
        available_count: 1,
        capacity: 4,
        beds: [
          { id: 'b-busy-1', room_id: 'r-busy', label: 'تخت ۱', status: 'occupied', occupant_user_id: 'u1', occupant_name: 'علی', request_id: 'req-1' },
          { id: 'b-busy-2', room_id: 'r-busy', label: 'تخت ۲', status: 'available', occupant_user_id: null, occupant_name: null, request_id: null },
        ],
      }),
      makeRoom({
        id: 'r-ideal',
        block_id: 'block-a',
        room_number: '104',
        available_count: 3,
        capacity: 4,
        beds: [
          { id: 'b-ideal-1', room_id: 'r-ideal', label: 'تخت ۱', status: 'available', occupant_user_id: null, occupant_name: null, request_id: null },
        ],
      }),
    ]

    const ranked = rankAvailableBeds(rooms, 'block-a')
    expect(ranked.map((r) => r.bed.id)).toEqual(['b-ideal-1', 'b-busy-2', 'b-other-1'])
    expect(ranked[0]?.recommended).toBe(true)
    expect(ranked[1]?.recommended).toBe(false)
  })
})
