# Using the phone away from home

Get local Wi-Fi access working first.

- Use a private network app (for example Tailscale) on both devices, signed in to your own account. Nothing is opened to the public internet.
- Do not forward a router port to the app, and do not put it on a public tunnel. It can run commands on your computer.
- The app checks the address a request is sent to, so a private network address may be refused until the app is set up to allow it. This has not been tried.
- Turn Phone access off when you are done.
