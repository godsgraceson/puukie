# How React runs puukie in your browser

Try adding two Masala Dosas to the bag. The quantity changes immediately. The kitchen sees an order only after you submit checkout and the API accepts it. That difference is a way to understand where the app runs.

## Start with the files

| File type | Example | What runs it |
| --- | --- | --- |
| HTML | [client/index.html](../client/index.html) | The browser reads this document. It contains the empty `div` with ID `root` and a module script |
| JavaScript or JS | [api.js](../client/src/services/api.js) | Browser code builds HTTP requests. Node runs separate JavaScript under `server/src` |
| JSX | [Food.jsx](../client/src/pages/Food.jsx) | Vite transforms JavaScript containing markup-like JSX into browser JavaScript. A component is a function that describes part of the page |
| CSS | [styles.css](../client/src/styles.css) | The browser applies layout, type, colours, mobile rules and theme variables to the resulting elements |
| TypeScript or TS | [prisma7.config.ts](../server/prisma7.config.ts) | TypeScript adds type annotations to JavaScript. Here it appears in Prisma configuration and generated database code on the server |
| Prisma schema | [schema.prisma](../server/prisma/schema.prisma) | Prisma generates a database client in `server/generated/prisma`. The server imports its `client.ts` through [prisma.js](../server/src/prisma.js) |

The current React pages use JavaScript and JSX. A React project using TypeScript would typically put components in `.tsx` files. A type checker can flag mistakes such as passing a string where a number is expected before deployment. This project validates incoming data at runtime with [Zod schemas](../server/src/validation/schemas.js). JSON travelling across a network needs those checks even if both programs use TypeScript.

## What happens after you enter /food

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Website server
    participant A as Express API
    participant D as PostgreSQL
    B->>W: GET /food
    W-->>B: HTML, then JS and CSS requests
    B->>B: React Router selects Food
    B->>A: GET /api/restaurants
    A->>D: Prisma reads visible restaurants
    D-->>A: Restaurant records
    A-->>B: JSON array
    B->>B: Update state and render cards
```

1. The first request asks for a **page**. Docker forwards port 8080 to Express inside the container. Express serves the React build, including a fallback to `index.html` for a direct visit to `/food`. In native development Vite serves the page at port 5173. The browser requests the JavaScript, styles and other assets named by the page.
2. In [main.jsx](../client/src/main.jsx), `createRoot` gives React control of the root element. `BrowserRouter` reads the address. `AuthProvider` makes staff session information available to pages. `App` renders the matching route. **Rendering** is React calling components to work out what should appear. React then applies the needed changes to the browser’s document tree, called the DOM.
3. [App.jsx](../client/src/App.jsx) maps the path to a component. The shared [PublicLayout](../client/src/layouts/PublicLayout.jsx) supplies the header, theme control and footer. Its `Outlet` marks where the chosen page appears.
4. [Food.jsx](../client/src/pages/Food.jsx) starts with an empty restaurant list and a loading state. After the component appears, `useEffect` starts the request. `api.get("/restaurants")` adds the default `/api` prefix. The API client uses the browser’s `fetch` function and decodes JSON.
5. Express combines the `/api` prefix in [index.js](../server/src/index.js) with `/restaurants` in [student.routes.js](../server/src/routes/student.routes.js). Prisma reads PostgreSQL. The handler derives `acceptsOrders` from the owner link and returns public fields.
6. `setRestaurants` changes React **state**, the data held for this screen. React renders again. The code uses `filter` to pick matches and `map` to produce a card for each result. Each card uses its database ID as a key so React can recognise it after the list changes.

### Two different meanings of route

| Browser path | What the visitor sees | Example API request from that screen |
| --- | --- | --- |
| `/food?orderable=1` | Only restaurants taking orders. The filter is in the URL | `GET /api/restaurants` |
| `/food/52` | Menu for the Test Kitchen in the verified Docker run | `GET /api/restaurants/52/menu` |
| `/ride` | Ride form and rider availability | `GET /api/available-riders` and `POST /api/rides` |
| `/login` | Sign-in form | `POST /api/login` |
| `/dashboard` | Kitchen, rider or admin screen selected from the signed-in role | For instance, `GET /api/rider/deliveries` |

Always check the `id` in `GET /api/restaurants` first. The verified database returned 18 restaurants and assigned ID 52 to the Test Kitchen. IDs can have gaps. A guessed ID of 18 returned HTTP 404. Substitute your own ID in both paths.

Clicking a React `Link` typically updates browser history and the selected component. A hard refresh asks the server for that page again. An API request instead asks Express to read or change data. A working deep link therefore needs the page fallback **and** correct routing for `/api/*`. [Vite forwarding](../client/vite.config.js) · [Vercel routing](../vercel.json)

## Trace a click in DevTools

1. Start the [local demo](../README.md#run-with-docker-compose). In Chrome open **View → Developer → Developer Tools**, choose **Network**, leave recording on and filter by **Fetch/XHR**. Reload `/food`.
2. Select `restaurants`. In **Headers** look for GET and 200. In **Response** find the Test Kitchen ID. Search for it in the page’s search box. The existing list is filtered in the browser. Observe how the request count changes when you then open the menu.
3. In [RestaurantMenu.jsx](../client/src/pages/RestaurantMenu.jsx), `AddDish` holds a draft quantity. The plus button changes that draft. **Add 2 to bag** calls `change` and stores the quantity by menu item ID. The displayed count and subtotal are derived from the bag. Inspect Network again. No order has been submitted yet.
4. Fill the form with practice values and place a COD order. Inspect `POST /api/orders`. The request payload contains the restaurant, menu item ID, quantity, delivery fields, payment method and request token. The response returns an order number, booking token and server totals. Treat those tokens and phone numbers as private when sharing screenshots.
5. Keep Network open. The student tracker asks for the latest order about every 10 seconds while active. The kitchen checks about every 12 seconds and the rider dashboard every 8 seconds. The ride tracker checks about every 6 seconds. Updates can therefore appear at slightly different times.
6. Refresh the student menu after placing the order. Its tracking ID and token survive in tab session storage. An unsent bag exists in the mounted component and can disappear on refresh. Staff login and theme settings use local storage shared across tabs at the same origin. The database holds the actual order.

`useEffect` also supplies cleanup functions. For example the food page aborts an old request when leaving that screen. Polling components clear timers. This prevents an earlier page’s response from replacing a newer view. The API middleware still checks staff identities, roles and booking tokens on the server. [Auth context](../client/src/hooks/useAuth.jsx) · [Protected route](../client/src/components/ProtectedRoute.jsx) · [Server authorization](../server/src/middleware/auth.js)

## Practice diagnosing failures

| Hypothetical report | How to isolate it | Repair and later upgrade |
| --- | --- | --- |
| Clicking Food works, refreshing the menu returns 404 | Inspect the first document request and the separate menu JSON request | Restore the website fallback with API paths excluded. Add a direct menu refresh to browser tests |
| The screen is blank after a deploy | Look for a missing hashed JavaScript file or a browser exception | Serve the matching build. Retain old hashed assets through the rollout and revalidate HTML. Add frontend error reporting |
| A student sees the wrong bag total | Compare draft, quantities, menu price response and stored order snapshot | Reload the current price before a new order. Add a price-change confirmation if edits during checkout become common |
| Everyone refreshes at lunchtime and status checks lag | Count calls per tab and compare API latency, DB pool use and polling intervals | Pause hidden-tab polling, spread retries over time and consider server-sent events for frequently changing statuses |
| Pages become harder to change safely | Compare the expected order shape with the actual API response | Gradually introduce JS type checking, shared response contracts, TSX and a type-check job. Keep runtime validation |

For online payments, [a webhook](payment.md#local-webhooks-with-docker-and-ngrok) can change PostgreSQL while the browser is closed. Open a tracker and watch the Network panel. React reads the order about every ten seconds while waiting for payment or a refund. The kitchen and admin order lists refresh about every twelve seconds. These GET requests read saved state. The manual status buttons issue separate POST requests that ask Express to contact Razorpay.

Read [API examples](api.md), [payment handoffs](payment.md) and [capacity planning](system-design.md) next.
