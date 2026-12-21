import React from "react";
import { Link } from "react-router-dom";
import { Icon } from "../components/Icon.jsx";

const services = [
  { title: "Food delivery", description: "Order from campus kitchens and get it delivered to your hostel or a campus landmark.", route: "/food", action: "Explore food", image: "/assets/dosa.webp", icon: "food" },
  { title: "Campus rides", description: "Book a ride with an approved student rider and meet at a campus landmark.", route: "/ride", action: "Book a ride", image: "/assets/bicycle.webp", icon: "ride" }
];

export default function Landing() {
  return (
    <>
      <section className="home-hero shell">
        <div className="hero-content">
          <div className="campus-label"><Icon name="pin" size={17} /> Pondicherry University</div>
          <h1>Campus life,<br /><em>sorted.</em></h1>
          <p>Food to your hostel. A ride across campus. puukie brings both within reach at Pondicherry University.</p>
          <div className="hero-actions">
            <Link className="button" to="/food"><Icon name="food" size={18} /> Order food <Icon name="arrow" size={18} /></Link>
            <Link className="button button-light" to="/ride"><Icon name="ride" size={19} /> Book a ride</Link>
          </div>
        </div>
        <figure className="hero-photo">
          <img src="/assets/campus.webp" alt="Two students walking with a bicycle on a palm-lined campus" fetchPriority="high" />
          <figcaption><Icon name="pin" size={17} /> Kalapet, Puducherry</figcaption>
        </figure>
      </section>
      <section className="home-services" aria-labelledby="services-title">
        <div className="shell">
          <h2 id="services-title">What do you need today?</h2>
          <div className="service-grid">
            {services.map((service) => (
              <Link className={`service-card service-${service.icon}`} to={service.route} key={service.route}>
                <img src={service.image} alt="" />
                <div className="service-copy">
                  <span className="service-icon"><Icon name={service.icon} size={20} /></span>
                  <h3>{service.title}</h3>
                  <p>{service.description}</p>
                  <span className="text-link">{service.action} <Icon name="arrow" size={17} /></span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
