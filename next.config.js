const withPWA = require("next-pwa");

module.exports = withPWA({
    // Next 12 SWC can zero the ZIP central directory size in minified DOCX exports.
    swcMinify: false,
    ...(process.env.LINGVA_BUILD_CPUS ? { experimental: { cpus: Number(process.env.LINGVA_BUILD_CPUS) } } : {}),
    pwa: {
        dest: "public"
    },
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    {
                        key: "Permissions-Policy",
                        value: "interest-cohort=()"
                    }
                ]
            }
        ]
    }
});
