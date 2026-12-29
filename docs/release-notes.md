Fixes for the first version of Mockingblood: a mock REST API from one `db.json`, with a page to see and edit your data.

### Fixed

- If another app already uses the port over IPv6, as many Node servers do, Mockingblood now says so. Before, it started anyway and `localhost` showed the other app
- A request over 1 MB, such as one with a photo in it, now gets a clear message. Before, your page only saw a CORS error
- The data page no longer freezes when the connection is lost for a moment, for example on a phone
- Opening a list with a name that no address can lead to no longer shows an error message
- Very large numbers, such as `1e999`, are filtered and sorted correctly
- The addresses in the terminal work for names with spaces and slashes

### Download

| System | File |
|---|---|
| Windows 10 and 11 | `mockingblood-windows-x86_64.zip` |
| Linux with glibc 2.34 or newer | `mockingblood-linux-x86_64.tar.gz` |
| Mac with Apple silicon, macOS 15 or newer | `mockingblood-macos-arm64.tar.gz` |

Unpack it and run `mockingblood db.json` in that folder (`.\mockingblood.exe db.json` on Windows, `./mockingblood db.json` elsewhere). `SHA256SUMS.txt` has the checksums.

The programs are not signed, so Windows or macOS may warn you the first time. The [README](https://github.com/RazanTandan/MockingBlood#readme) says what to do, and what is not supported yet.
