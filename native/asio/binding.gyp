{
  "targets": [
    {
      "target_name": "teac144_asio",
      "sources": [
        "src/addon.cpp",
        "src/asio_host_win32.cpp"
      ],
      "include_dirs": [
        "src"
      ],
      "defines": [
        "NAPI_VERSION=8",
        "NODE_ADDON_API_DISABLE_CPP_EXCEPTIONS"
      ],
      "cflags_cc": [
        "-std=c++20",
        "-O2",
        "-Wall",
        "-Wextra"
      ],
      "conditions": [
        [
          "OS=='win'",
          {
            "msvs_settings": {
              "VCCLCompilerTool": {
                "AdditionalOptions": [
                  "/std:c++20",
                  "/O2",
                  "/EHsc",
                  "/W4"
                ],
                "ExceptionHandling": 1
              }
            },
            "libraries": [
              "ole32.lib",
              "advapi32.lib",
              "winmm.lib",
              "avrt.lib",
              "user32.lib"
            ],
            "conditions": [
              [
                "asio_sdk_dir!=''",
                {
                  "defines": [
                    "TEAC144_HAS_ASIO_SDK=1"
                  ],
                  "include_dirs": [
                    "<(asio_sdk_dir)/common",
                    "<(asio_sdk_dir)/host",
                    "<(asio_sdk_dir)/host/pc"
                  ]
                }
              ]
            ]
          }
        ]
      ]
    }
  ],
  "variables": {
    "asio_sdk_dir%": ""
  }
}
