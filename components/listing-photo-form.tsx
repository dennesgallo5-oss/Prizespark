"use client";

import { useActionState } from "react";
import { addListingPhoto, removeListingPhoto } from "@/server/marketplace/actions";
import { MAX_LISTING_PHOTOS, type FormState, type ListingPhotoView } from "@/lib/types";
import { FormNotice } from "@/components/text-field";
import { SubmitButton } from "@/components/submit-button";

export function ListingPhotoManager({
  listingId,
  photos,
}: {
  listingId: string;
  photos: ListingPhotoView[];
}) {
  return (
    <div className="space-y-4">
      {photos.length === 0 ? (
        <p className="text-sm text-mist">No photos yet.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {photos.map((photo) => (
            <li key={photo.id} className="space-y-2">
              {photo.url ? (
                // Signed storage URLs expire and are not a fixed image host.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photo.url}
                  alt=""
                  className="aspect-square w-full rounded-xl border border-white/10 object-cover"
                />
              ) : (
                <div className="flex aspect-square items-center justify-center rounded-xl border border-white/10 bg-navy-950 text-xs text-mist-dim">
                  Photo unavailable
                </div>
              )}
              <RemovePhotoForm listingId={listingId} photoId={photo.id} />
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX_LISTING_PHOTOS ? <AddPhotoForm listingId={listingId} /> : null}
      <p className="text-xs text-mist-dim">
        JPEG, PNG, WEBP, or GIF. Up to 5 MB each. Up to {MAX_LISTING_PHOTOS} photos.
      </p>
    </div>
  );
}

function AddPhotoForm({ listingId }: { listingId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    addListingPhoto,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="listingId" value={listingId} />
      <div className="space-y-1.5">
        <label htmlFor="photo" className="block text-sm font-medium text-mist">
          Add a photo
        </label>
        <input
          id="photo"
          name="photo"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          required
          className="block w-full text-sm text-mist file:mr-3 file:rounded-full file:border-0 file:bg-electric-500 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-navy-950"
        />
      </div>
      <FormNotice error={state?.error} message={state?.message} />
      <SubmitButton pendingLabel="Uploading…">Add photo</SubmitButton>
    </form>
  );
}

function RemovePhotoForm({ listingId, photoId }: { listingId: string; photoId: string }) {
  const [state, formAction] = useActionState<FormState | undefined, FormData>(
    removeListingPhoto,
    undefined,
  );

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="photoId" value={photoId} />
      <SubmitButton pendingLabel="Removing…">Remove</SubmitButton>
      <FormNotice error={state?.error} message={state?.message} />
    </form>
  );
}
