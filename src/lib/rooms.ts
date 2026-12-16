import type { Room, RoomId } from "../../shared/model";

/** The position updates that move a room one place up or down. Renumbers from 1 so equal positions cannot make a move a no-op. */
export function moveRoom(rooms: readonly Room[], id: RoomId, direction: "up" | "down"): { id: RoomId; position: number }[] {
  const order = [...rooms];
  const from = order.findIndex((r) => r.id === id);
  const to = direction === "up" ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= order.length) return [];
  order.splice(to, 0, ...order.splice(from, 1));
  return order.flatMap((room, i) => (room.position === i + 1 ? [] : [{ id: room.id, position: i + 1 }]));
}
