import { api, unwrap } from "@/services/api";
import type { Address, AddressInput, DeliveryCity } from "@/types/address";

/** `GET /users/addresses`, default address first. */
export async function getAddresses(): Promise<Address[]> {
  const response = await api.get("/users/addresses");
  return unwrap<Address[]>(response.data);
}

/** `POST /users/addresses` */
export async function createAddress(input: AddressInput): Promise<Address> {
  const response = await api.post("/users/addresses", input);
  return unwrap<Address>(response.data);
}

/** `PATCH /users/addresses/:id` */
export async function updateAddress(id: string, input: AddressInput): Promise<Address> {
  const response = await api.patch(`/users/addresses/${encodeURIComponent(id)}`, input);
  return unwrap<Address>(response.data);
}

/** `DELETE /users/addresses/:id`; the backend promotes another address when the default is removed. */
export async function deleteAddress(id: string): Promise<void> {
  await api.delete(`/users/addresses/${encodeURIComponent(id)}`);
}

/** `PATCH /users/addresses/:id/default` */
export async function setDefaultAddress(id: string): Promise<Address> {
  const response = await api.patch(`/users/addresses/${encodeURIComponent(id)}/default`);
  return unwrap<Address>(response.data);
}

/** `GET /users/delivery-areas` */
export async function getDeliveryAreas(): Promise<DeliveryCity[]> {
  const response = await api.get("/users/delivery-areas");
  return unwrap<DeliveryCity[]>(response.data);
}
