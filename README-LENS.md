# JASCO Lens visual product search

## Frontend configuration

Set this deployment configuration before the app's main script runs:

```html
<script>
  window.JASCO_VISUAL_SEARCH_CONFIG = {
    endpoint: '/api/catalogue/visual-search'
  };
</script>
```

The endpoint must use HTTPS in production. It receives one `image` file in a `multipart/form-data` POST. The frontend resizes images to a maximum 1600-pixel longest edge and sends JPEG where the browser can decode the selected format. The maximum accepted original file size is 15 MB.

## Expected response

```json
{
  "queryText": "black wireless headphones",
  "matches": [
    { "productId": 123, "score": 0.96 },
    { "productId": 456, "score": 0.82 }
  ]
}
```

`matches` should be ordered by descending confidence and contain IDs that exist in the current JASCO catalogue. `queryText` is optional but helps with text fallback when no IDs are returned. Do not return private supplier cost or internal partner data.

## Server responsibilities

- Authenticate/limit anonymous traffic and prevent abuse.
- Validate image MIME type, actual file signature, dimensions and size.
- Use a server-held vision model/API key; never expose secrets in frontend JavaScript.
- Compare the image with JASCO's current active product catalogue and return only public product IDs and confidence scores.
- Delete temporary photos after processing and document the image retention policy.
- Rate-limit requests and return safe JSON error messages.

The frontend camera flow is ready, but product recognition remains inactive until this endpoint is deployed and tested. It does not use or claim to be Google's proprietary Lens service.

## Latest mobile Lens interface refinement
- The camera now captures automatically after the live preview starts, without a shutter/capture button.
- The captured image appears in the preview with a small X control to discard it and resume the camera.
- A single prominent **Search item** button submits the captured image to the configured visual-search endpoint.
- Gallery selection remains available as a fallback.
- The search bar is more compact and the camera icon button is black.
- The global search bar is hidden on the Account screen.

The automatic capture is a timed capture (about 2.4 seconds after the camera is ready); it does not yet perform object-detection/stability analysis on-device. Actual product recognition still depends on the secure visual-search backend described above.
