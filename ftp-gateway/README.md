# FBI FTP Gateway

FTP and FTPS uploads from cameras and other devices, saved straight into File Studio projects.

- Logins are made in the portal: open a project, then **FTP / Camera**. Each login can only add files to its own folder. It cannot download, delete or see other projects.
- Files go to the same bucket and `files` table as portal uploads and count against the project owner's storage plan.
- Each device gets a folder per day, and each file carries the device name, date and time: `EOS R 2026-12-27/EOS R_2026-12-27_14-32-05_IMG_0001.JPG`. The time is when the file started arriving, in `FTP_TIMEZONE` (default Africa/Accra). RAW and JPEG of one shot share the same time. Camera folders such as DCIM/100CANON are left out; other subfolders are kept.
- A name that is already taken is kept as `NAME (2).JPG`. An interrupted transfer is never saved.
- Devices must use **passive mode**.

## Why there are two services

Railway gives a service one public TCP port. FTP needs one for commands and one for file data.
Both services use this folder as their root directory:

| Service | Listens on | Variables |
| --- | --- | --- |
| FBI FTP Gateway | 2121 (public), 2122 (private) | `DATABASE_URL`, `S3_*` as on the main app, `FTP_DATA_PUBLIC_HOST` and `FTP_DATA_PUBLIC_PORT` (the relay's public TCP address), optional `FTP_TLS_CERT` and `FTP_TLS_KEY` for FTPS |
| FBI FTP Data Relay | 2122 (public) | `FTP_ROLE=relay`, `RELAY_TARGET_HOST` (the gateway's private domain), `RELAY_TARGET_PORT=2122` |

Run one replica of each. The main app needs `FTP_PUBLIC_HOST` and `FTP_PUBLIC_PORT` (the gateway's public TCP address); until they are set the portal says FTP is not switched on.
