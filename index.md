---
layout: default
title: Siddhartha Prasad
---


<h1 class="sr-only">Siddhartha Prasad</h1>

<div class="job-market-callout" markdown="1">
**📣 On the job market.** I am looking for positions starting in **Summer/Fall 2027**.

<div class="project-actions">
  <a class="project-action project-action-more" href="/research-statement.pdf">Research Statement</a>
  <a class="project-action project-action-more" href="/teaching-statement.pdf">Teaching Statement</a>
</div>
</div>

<img src="/assets/img/me.jpg" alt="Siddhartha Prasad on Whidbey Island, Washington, in 2021" class="home-photo" />


I am a PhD student in Computer Science at Brown, advised by [Shriram Krishnamurthi](https://cs.brown.edu/~sk/). I work in programming languages and formal methods, with a focus on the gap between what people mean and what computational systems do.

My time as a software engineer[^1] taught me that programming is not just the mechanical task of writing code; it is also the cognitive work of formalization and judgment. Whether you are a professional programmer or someone newly empowered by GenAI, you still have to decide what the system should do, evaluate tradeoffs, and determine whether the result is fit for purpose. Too many formal tools treat the specification as an input that has already been settled, rather than something programmers discover and revise through the process of building.
I am interested in how programming languages and formal methods can support this cognitive work as it happens, rather than entering only after the hard decisions have already been made. My research repurposes formal machinery traditionally aimed at automated analysis to support human understanding.

[^1]: At Microsoft, I worked on Windows' [XAML UI Framework](https://github.com/microsoft/microsoft-ui-xaml) from 2016-2018. I then worked on [Azure's AI services](https://azure.microsoft.com/en-us/products/ai-services), with a particular focus on containerizing AI, from 2018-2021.

<section class="currently">
  <h2 class="currently-heading">Current Projects</h2>
  <div class="currently-cards">
    <div class="currently-card">
      <h3 class="currently-card-name">Spytial: Diagramming By Refinement</h3>
      <span class="currently-card-desc">Every time you inspect a value (at the REPL, in a debugger, in a print statement) you should have the <em>option</em> of seeing a diagram.</span>
      <span class="currently-card-links">
        <a class="project-action project-action-blog" href="https://blog.brownplt.org/2026/05/22/spytial.html" target="_blank" rel="noopener">Making Diagrams as Cheap as printf</a>
        <a class="project-action project-action-tool" href="https://www.siddharthaprasad.com/spytial/playground/" target="_blank" rel="noopener">Try Spytial!</a>
        <a class="project-action project-action-more" href="/diagramming">Learn more →</a>
      </span>
    </div>
    <div class="currently-card">
      <h3 class="currently-card-name">PICK: Human-in-the-Loop Checking of GenAI Synthesis</h3>
      <span class="currently-card-desc">Check whether generated specifications capture what you mean by judging concrete examples.</span>
      <span class="currently-card-links">
        <a class="project-action project-action-blog" href="https://blog.brownplt.org/2026/06/09/pick.html" target="_blank" rel="noopener" aria-label="PICK blog post">Blog post</a>
        <a class="project-action project-action-tool" href="/pick#pick-tools">PICK tools: Regex and LTL</a>
        <a class="project-action project-action-more" href="/pick">Learn more →</a>
      </span>
    </div>
    <div class="currently-card">
      <h3 class="currently-card-name">Misconceptions in LTL and LTLf</h3>
      <span class="currently-card-desc">I think of human misconceptions
      as alternate semantics for the logic. </span>
      <span class="currently-card-links">
        <a class="project-action project-action-blog" href="https://blog.brownplt.org/2024/08/08/ltltutor.html" target="_blank" rel="noopener">LTL Tutor blog post</a>
        <a class="project-action project-action-tool" href="https://ltl-tutor.xyz" target="_blank" rel="noopener">Try LTL Tutor!</a>
        <a class="project-action project-action-more" href="/lineartemporallogic">Learn more →</a>
      </span>
    </div>
  </div>
</section>


{% comment %} Unified Recent News feed: talks + paper acceptances + awards, time-sorted.
   Each entry is "<YYYYMMDD sortkey>@@@<card html>"; we sort the strings (fixed-width
   numeric prefix => chronological) and reverse for newest-first. {% endcomment %}
{% assign today = site.time | date: "%Y-%m-%d" %}
{% assign feed = "" | split: "" %}

{% for talk in site.data.talks %}
  {% assign sortkey = talk.date | date: "%Y%m%d" %}
  {% assign td = talk.date | date: "%Y-%m-%d" %}
  {% capture card %}<article class="talk-card"><div class="talk-meta"><span class="talk-type talk-type-talk">Talk</span><span class="talk-date">{{ talk.date | date: "%b %-d, %Y" }}{% if td >= today %} <span class="talk-upcoming">Upcoming</span>{% endif %}</span></div><h3 class="talk-title">{{ talk.title }}</h3><div class="talk-venue">@ {% if talk.venue_short %}{{ talk.venue_short }}{% else %}{{ talk.venue }}{% endif %}</div>{% if talk.video_url or talk.slides_url %}<div class="talk-links">{% if talk.video_url %}<a href="{{ talk.video_url }}" class="talk-link">Video</a>{% endif %}{% if talk.slides_url %}<a href="{{ talk.slides_url }}" class="talk-link">Slides</a>{% endif %}</div>{% endif %}</article>{% endcapture %}
  {% capture entry %}{{ sortkey }}@@@{{ card }}{% endcapture %}
  {% assign one = entry | split: "###NEVER###" %}
  {% assign feed = feed | concat: one %}
{% endfor %}

{% assign recent_pubs = site.data.publications | where_exp: "p", "p.year >= 2025 and p.hide_recent_news != true" %}
{% for pub in recent_pubs %}
  {% assign sortkey = pub.year | append: "1215" %}
  {% capture card %}<article class="talk-card"><div class="talk-meta"><span class="talk-type talk-type-paper">Paper</span>{% if pub.awards %}<span class="talk-type talk-type-award">Award</span>{% endif %}<span class="talk-date">{{ pub.year }}{% if pub.status %} <span class="talk-upcoming">{{ pub.status }}</span>{% endif %}</span></div><h3 class="talk-title">{% if pub.paper_url %}<a href="{{ pub.paper_url }}">{{ pub.title }}</a>{% else %}{{ pub.title }}{% endif %}</h3><div class="talk-venue" title="{{ pub.venue }}">@ {% if pub.venue_short %}{{ pub.venue_short }}{% else %}{{ pub.venue }}{% endif %}</div>{% if pub.awards %}<div class="talk-awards">{% for award in pub.awards %}<span class="talk-award-badge">🏆 {{ award }}</span>{% endfor %}</div>{% endif %}{% if pub.paper_url or pub.blog_url %}<div class="talk-links">{% if pub.paper_url %}<a href="{{ pub.paper_url }}" class="talk-link">PDF</a>{% endif %}{% if pub.blog_url %}<a href="{{ pub.blog_url }}" class="talk-link">Blog</a>{% endif %}</div>{% endif %}</article>{% endcapture %}
  {% capture entry %}{{ sortkey }}@@@{{ card }}{% endcapture %}
  {% assign one = entry | split: "###NEVER###" %}
  {% assign feed = feed | concat: one %}
{% endfor %}

{% assign feed = feed | sort | reverse %}

{% if feed.size > 0 %}
<section class="talks-widget">
  <h2 class="talks-heading">Recent News</h2>
  <div class="talks-carousel">
    <button type="button" class="talks-nav prev" aria-label="Previous news items">‹</button>
    <div class="talks-track" role="region" aria-label="Recent news carousel" tabindex="0">
      {% for item in feed %}{% assign parts = item | split: "@@@" %}{{ parts[1] }}{% endfor %}
    </div>
    <button type="button" class="talks-nav next" aria-label="Next news items">›</button>
  </div>
</section>
{% endif %}

<section class="currently" aria-labelledby="sound-projects-title">
  <h2 class="currently-heading" id="sound-projects-title"><a href="/sonifications/">Sonifications</a></h2>
  <p><a href="/sonifications/jugalbandi/" lang="hi">जुगलबंदी</a> turns live blitz chess into a duet for sitar and sarod. <a href="/sonifications/numtot/">Charlie Cahd</a> plays jazz from the movements of the Boston T.</p>
</section>

<!--
<div class="project-list mb-5">

  <a href="/diagramming" class="project-card-link">
    <div class="project-card">
      <h3 class="project-title">Diagramming and Spatiality</h3>
      <p class="project-description">
      The most important aspect of a diagram is how it is spatially arranged, not its aesthetic rendering. I am interested in understanding the spatial operations that are needed to build useful diagrams.
      </p>
    </div>
  </a>

  <a href="/lineartemporallogic" class="project-card-link">
    <div class="project-card">
      <h3 class="project-title">Linear Temporal Logic</h3>
      <p class="project-description">
        This project involves understanding and addressing misconceptions that
        practioners have when working in LTL.
      </p>
    </div>
  </a>


  <a href="https://forge-fm.org" class="project-card-link">
    <div class="project-card">
      <h3 class="project-title">Forge</h3>
      <p class="project-description">Forge is a sibling of the Alloy language designed with 
      pedagogy in mind. Key features include a gradual progression of (sub)languages,
      unit testing for logical predicates, and support for domain-specific visualizations.

</p>
    </div>
  </a>

  <a href="https://blog.brownplt.org/2024/01/01/examplar.html" class="project-card-link">
    <div class="project-card">
      <h3 class="project-title">Examplar</h3>
      <p class="project-description"> An IDE for Pyret that helps students check their understanding early by letting them write input–output examples and get instant feedback on whether these example suites are valid and thorough.
      </p>
    </div>
  </a>

</div>
-->








<!-- - I'm particularly proud of my formalization of [Kleene Algebra](https://leanprover-community.github.io/mathlib4_docs/Mathlib/Algebra/Order/Kleene.html) as part of the Lean Mathlib project.
- I try to be involved with the New England Programming Languages community(see talks at [NEPLS 2025](https://nepls.org/Events/34/abstracts.html#prasad), [Racket Con 2022](https://con.racket-lang.org/2022/)) -->
