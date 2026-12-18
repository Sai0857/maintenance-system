# Android local testing

Run the ECMMS backend and frontend on the computer, then connect the phone and computer to the same Wi-Fi. On Android, enable **Developer options → Wireless debugging**. Select **Pair device with pairing code** and use the IP address and temporary pairing port shown there:

```powershell
adb pair PHONE_IP:PAIRING_PORT
```

Enter the pairing code when ADB prompts. The main Wireless debugging screen shows a separate connection port. From the repository root, use that port to connect, forward the app, and launch the installed APK:

```powershell
.\android\open-wireless.ps1 -Device PHONE_IP:CONNECTION_PORT
```

Pass `-Adb` if Platform Tools are outside PATH and `android/build/sdk`. With one phone connected or advertising Wireless debugging, omit `-Device`.

To keep the connection active, run `watch-wireless.ps1` on the computer with `-ServiceName` set to the phone's paired service name and `-Device` set to its current connection IP and port. Read the service name from `adb mdns services` while the phone advertises `_adb-tls-connect._tcp`. The watcher follows that service when the address changes and restores forwarding without relaunching the app. Keep it running alongside the local servers.

An older Wi-Fi APK may show **Use USB instead**. That button selects the loopback connection, which works over either ADB transport. Leave the computer running and Wireless debugging connected while using the app. This setup is for local testing.
