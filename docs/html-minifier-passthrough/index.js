// html-minifier-terser has open advisories and no fixed release. It saves about 2% of the compressed HTML of the
// docs site, so the root package.json overrides it with this package. Remove both when Docusaurus 4, which does
// not use html-minifier-terser, is the version here.
exports.minify = async html => html;
