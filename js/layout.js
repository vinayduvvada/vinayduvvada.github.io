// Single source for the site header and footer on every page.
// Pages carry empty placeholders with reserved min-height in css/style.css.
// Relative paths only, never root-relative: works on GitHub Pages root,
// IntelliJ localhost preview, and any subfolder serving.
// Base is derived from this script's own src (js/layout.js or ../js/layout.js).
(function () {
    var script = document.currentScript;
    var src = script ? script.getAttribute('src') || '' : '';
    var base = src.replace(/js\/layout\.js(?:[?#].*)?$/, '');
    if (base === src) base = '';

    var LINKS = [
        { label: 'Home', href: base + 'index.html' },
        { label: 'Blog', href: base + 'blog.html' },
        { label: 'Projects', href: base + 'projects.html' },
        { label: 'Tools', href: base + 'tools.html' },
        { label: 'Patterns', href: base + 'patterns.html' },
        { label: 'About', href: base + 'about.html' }
    ];

    function siteRelativePath() {
        try {
            var scriptUrl = new URL(script.src, window.location.href);
            var rootPath = scriptUrl.pathname.replace(/js\/layout\.js$/, '');
            var path = window.location.pathname;
            if (path.indexOf(rootPath) === 0) return path.slice(rootPath.length);
        } catch (e) { /* fall through to suffix matching */ }
        return window.location.pathname.replace(/^\//, '');
    }

    function activeLabel(path) {
        if (path === '' || path === 'index.html') return 'Home';
        if (path === 'blog.html' || path === 'post.html' || path.indexOf('posts/') === 0) return 'Blog';
        if (path === 'projects.html' || path === 'project.html' || path.indexOf('projects/') === 0) return 'Projects';
        if (path === 'tools.html' || path.indexOf('tools/') === 0) return 'Tools';
        if (path === 'patterns.html' || path.indexOf('patterns/') === 0) return 'Patterns';
        if (path === 'about.html') return 'About';
        return '';
    }

    var active = activeLabel(siteRelativePath());

    var header = document.getElementById('site-header');
    if (header) {
        header.classList.add('header');
        header.innerHTML =
            '<nav class="navbar">' +
                '<a href="' + base + 'index.html" class="logo">V<span class="logo-dot">.</span></a>' +
                '<button class="nav-toggle" id="navToggle" aria-label="Toggle navigation">' +
                    '<span></span><span></span><span></span>' +
                '</button>' +
                '<div class="nav-links" id="navLinks">' +
                    LINKS.map(function (link) {
                        var cls = link.label === active ? ' class="active" aria-current="page"' : '';
                        return '<a href="' + link.href + '"' + cls + '>' + link.label + '</a>';
                    }).join('') +
                '</div>' +
                '<button class="theme-toggle" aria-label="Dark theme" title="Dark"><i class="fas fa-moon"></i></button>' +
            '</nav>';
        var onScroll = function () {
            header.classList.toggle('scrolled', window.scrollY > 50);
        };
        window.addEventListener('scroll', onScroll);
        onScroll();
    }

    var footer = document.getElementById('site-footer');
    if (footer) {
        footer.classList.add('footer');
        footer.innerHTML =
            '<div class="footer-content">' +
                '<div class="footer-brand">' +
                    '<a href="' + base + 'index.html" class="footer-logo">V<span class="logo-dot">.</span></a>' +
                    '<p>Building, writing, and sharing, one commit at a time.</p>' +
                '</div>' +
                '<div class="footer-nav">' +
                    '<h4>Navigate</h4>' +
                    LINKS.map(function (link) {
                        return '<a href="' + link.href + '">' + link.label + '</a>';
                    }).join('') +
                '</div>' +
                '<div class="footer-social">' +
                    '<h4>Connect</h4>' +
                    '<div class="social-icons">' +
                        '<a href="https://github.com/vinayduvvada" target="_blank" rel="noopener" aria-label="GitHub"><i class="fab fa-github"></i></a>' +
                        '<a href="https://linkedin.com/in/vinayduvvada" target="_blank" rel="noopener" aria-label="LinkedIn"><i class="fab fa-linkedin-in"></i></a>' +
                        '<a href="mailto:vinay.chowdary518@gmail.com" aria-label="Email"><i class="fas fa-envelope"></i></a>' +
                    '</div>' +
                '</div>' +
            '</div>' +
            '<div class="footer-bottom">' +
                '<p>&copy; 2025-2026 Vinay Duvvada. All rights reserved.</p>' +
                '<p style="color: var(--text-muted); font-size: 0.85rem; margin-top: 0.5rem;">AI Disclosure: Blog images on this site are AI-generated, and blog text is formatted with AI assistance. Blog ideas are inspired by the latest technology news and blogs.</p>' +
            '</div>';
    }
})();
