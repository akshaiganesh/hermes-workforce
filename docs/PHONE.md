# The app on your phone

Over [Tailscale](https://tailscale.com), from anywhere, without opening a port to your home network or the internet. The app keeps listening on this computer only; Tailscale Serve brings in your own devices, encrypted.

1. `tailscale serve --bg --https=8791 http://127.0.0.1:8791`, then `tailscale serve status` shows the address.
2. Put that address and your Tailscale account in the app's settings file, and restart the app:
   ```
   WORKFORCE_TAILNET_URL=https://your-pc.your-tailnet.ts.net:8791
   WORKFORCE_TAILNET_USER=you@example.com
   ```
3. Open the address on the phone, with Tailscale switched on. The bare IP number does not work: the certificate belongs to the name.

Tailscale tells the app which account asks. Other people in the same tailnet, and devices without an account, are refused. **Never use `tailscale funnel` for it:** that is the public internet. The app would refuse those visitors too.

Switch it off: `tailscale serve --https=8791 off`.
