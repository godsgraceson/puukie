export function withCatalogImage(record, type) {
  const { upload, ...rest } = record;
  return {
    ...rest,
    image: upload ? `/api/media/${type}/${record.id}` : record.image
  };
}

export const uploadedImageId = {
  restaurants: { select: { restaurantId: true } },
  "menu-items": { select: { menuItemId: true } }
};
