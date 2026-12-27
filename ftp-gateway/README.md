# FBI FTP Gateway

FTP and FTPS uploads from cameras and other devices, saved straight into File Studio projects.

- Logins are made in the portal: open a project, then **FTP / Camera**. Each login can only add files to its own folder. It cannot download, delete or see other projects.
- Files go to the same bucket and `files` table as portal uploads and count against the project owner's storage plan.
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
